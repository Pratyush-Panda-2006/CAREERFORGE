export const SAMPLE_MENU = [
  {id:'soup',name:'Garden soup',category:'starter',priceCents:450,servings:1,maxQuantity:12,allergens:[],tags:['vegan','vegetarian']},
  {id:'salad',name:'Orchard salad',category:'starter',priceCents:650,servings:2,maxQuantity:8,allergens:['nuts'],tags:['vegan','vegetarian']},
  {id:'risotto',name:'Mushroom risotto',category:'main',priceCents:1200,servings:2,maxQuantity:12,allergens:['dairy'],tags:['vegetarian']},
  {id:'stew',name:'Lentil sharing pot',category:'main',priceCents:1500,servings:3,maxQuantity:8,allergens:[],tags:['vegan','vegetarian']},
  {id:'tart',name:'Pear tart',category:'dessert',priceCents:700,servings:2,maxQuantity:8,allergens:['gluten','dairy'],tags:['vegetarian']},
  {id:'sorbet',name:'Berry sorbet',category:'dessert',priceCents:350,servings:1,maxQuantity:12,allergens:[],tags:['vegan','vegetarian']},
  {id:'special',name:'Chef special (declarations pending)',category:'main',priceCents:300,servings:2,maxQuantity:6,allergens:null,tags:[]}
];
const int = (n,min,max) => Number.isSafeInteger(n) && n>=min && n<=max;
const list = (v,max) => Array.isArray(v) && v.length<=max && v.every(x=>typeof x==='string' && /^[a-z][a-z-]{0,31}$/.test(x)) && new Set(v).size===v.length;
export function validatePlan(menu,request) {
  if (!Array.isArray(menu) || !menu.length || menu.length>12) throw new Error('Use between 1 and 12 dishes.');
  const ids=new Set();
  for (const dish of menu) {
    if (!dish || typeof dish!=='object' || !list([dish.id],1) || ids.has(dish.id) || typeof dish.name!=='string' || !dish.name.trim() || dish.name.length>80 ||
        !list([dish.category],1) || !int(dish.priceCents,0,1000000) || !int(dish.servings,1,12) || !int(dish.maxQuantity,0,24) ||
        !(dish.allergens===null || list(dish.allergens,12)) || !list(dish.tags,12)) throw new Error('Invalid dish metadata or duplicate ID.');
    ids.add(dish.id);
  }
  if (!request || !int(request.groupSize,1,24) || !int(request.budgetCents,0,1000000) || !list(request.requiredCategories,4) ||
      !list(request.exclusions,12) || typeof request.strictUnknown!=='boolean' || !list(request.requiredTags,4)) throw new Error('Invalid request: group 1–24, budget in cents, and bounded unique preference lists are required.');
  return {menu:structuredClone(menu),request:structuredClone(request)};
}
export function importPlan(text) {
  if (typeof text!=='string' || new TextEncoder().encode(text).length>65536) throw new Error('Import must be at most 64 KiB.');
  let data; try { data=JSON.parse(text); } catch { throw new Error('Import is not valid JSON.'); }
  if (!data || data.version!==1) throw new Error('Unsupported plan version.');
  return validatePlan(data.menu,data.request);
}
export function exportPlan(menu,request) { const plan=validatePlan(menu,request); return JSON.stringify({version:1,...plan},null,2); }
function better(a,b) {
  if (!b || a.cost!==b.cost) return !b || a.cost<b.cost;
  if (a.servings!==b.servings) return a.servings<b.servings;
  // Stable ID order: lexicographically smaller quantity vector wins exact ties.
  for (let i=0;i<a.quantities.length;i++) if (a.quantities[i]!==b.quantities[i]) return a.quantities[i]<b.quantities[i];
  return false;
}
export function optimizeMenu(rawMenu,rawRequest) {
  const {menu,request}=validatePlan(rawMenu,rawRequest);
  menu.sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
  const exclusions=[];
  const eligible=menu.filter(dish=>{
    const reasons=[];
    if (dish.allergens===null && request.strictUnknown) reasons.push('Unknown allergen declarations excluded by strict mode');
    if (dish.allergens?.some(a=>request.exclusions.includes(a))) reasons.push('Contains excluded ingredient/allergen');
    if (request.requiredTags.some(t=>!dish.tags.includes(t))) reasons.push('Missing required preference declaration');
    if (!dish.maxQuantity) reasons.push('Unavailable');
    if (reasons.length) exclusions.push({id:dish.id,name:dish.name,reasons});
    return reasons.length===0;
  });
  const fullMask=(1<<request.requiredCategories.length)-1;
  let states=new Map([['0:0',{cost:0,servings:0,mask:0,quantities:[]}]]);
  let work=0;
  for (const dish of eligible) {
    const next=new Map(); const category=request.requiredCategories.indexOf(dish.category);
    for (const state of states.values()) for (let quantity=0;quantity<=dish.maxQuantity;quantity++) {
      if (++work>250000) throw new Error('Planning work limit exceeded. Reduce dishes or quantities.');
      const cost=state.cost+quantity*dish.priceCents; if (cost>request.budgetCents) break;
      const servings=state.servings+quantity*dish.servings;
      const mask=state.mask | (quantity && category>=0 ? 1<<category : 0);
      const candidate={cost,servings,mask,quantities:[...state.quantities,quantity]};
      const key=`${Math.min(servings,request.groupSize)}:${mask}`;
      if (better(candidate,next.get(key))) next.set(key,candidate);
    }
    states=next;
  }
  const best=states.get(`${request.groupSize}:${fullMask}`);
  if (!best) return {feasible:false,reason:'No combination meets all serving, category, preference and budget constraints. No constraint was relaxed.',exclusions,work};
  return {feasible:true,totalCents:best.cost,totalServings:best.servings,items:eligible.flatMap((dish,i)=>best.quantities[i]?[{...dish,quantity:best.quantities[i]}]:[]),exclusions,work};
}
if (typeof document!=='undefined' && document.getElementById('planner-form')) {
  let menu=structuredClone(SAMPLE_MENU);
  const get=id=>document.getElementById(id);
  const status=get('planner-status'); const results=get('planner-results');
  const selected=id=>[...get(id).selectedOptions].map(x=>x.value);
  const request=()=>({groupSize:Number(get('group').value),budgetCents:parseMoney(get('budget').value),requiredCategories:selected('categories'),exclusions:selected('exclusions'),requiredTags:get('preference').value?[get('preference').value]:[],strictUnknown:get('strict').checked});
  function parseMoney(text) { if (!/^\d+(\.\d{1,2})?$/.test(text)) throw new Error('Budget must be a nonnegative amount with at most two decimals.'); const [whole,fraction='']=text.split('.'); return Number(whole)*100+Number(fraction.padEnd(2,'0')); }
  function show(tag,text,parent=results) { const el=document.createElement(tag); el.textContent=text; parent.append(el); return el; }
  get('planner-form').addEventListener('submit',event=>{
    event.preventDefault(); results.replaceChildren();
    try {
      const plan=optimizeMenu(menu,request()); status.textContent=plan.feasible?'Minimum-cost feasible plan found.':plan.reason;
      if (plan.feasible) { show('h2',`$${(plan.totalCents/100).toFixed(2)} · ${plan.totalServings} servings`); const ul=show('ul',''); plan.items.forEach(d=>show('li',`${d.quantity} × ${d.name} — $${(d.quantity*d.priceCents/100).toFixed(2)}`,ul)); }
      show('h3','Excluded dishes'); if (!plan.exclusions.length) show('p','None.'); plan.exclusions.forEach(d=>show('p',`${d.name}: ${d.reasons.join('; ')}`));
    } catch(error) { status.textContent=error.message; }
  });
  get('export').addEventListener('click',()=>{try { const url=URL.createObjectURL(new Blob([exportPlan(menu,request())],{type:'application/json'})); const a=document.createElement('a'); a.href=url;a.download='fictional-menu-plan.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),0); } catch(error) {status.textContent=error.message;} });
  get('import').addEventListener('change',async event=>{
    try {
      const file=event.target.files[0]; if (!file) return; if (file.size>65536) throw new Error('Import must be at most 64 KiB.');
      const plan=importPlan(await file.text());
      // UI supports the declared menu categories/preferences only. Reject unsupported requests visibly.
      for (const [id,values] of [['categories',plan.request.requiredCategories],['exclusions',plan.request.exclusions]]) if (values.some(v=>![...get(id).options].some(o=>o.value===v))) throw new Error('Imported preferences are not supported by this form.');
      if (plan.request.requiredTags.length>1 || plan.request.requiredTags.some(v=>!['vegan','vegetarian'].includes(v))) throw new Error('Imported dietary preference is not supported by this form.');
      menu=plan.menu;const r=plan.request;get('group').value=r.groupSize;get('budget').value=(r.budgetCents/100).toFixed(2);get('strict').checked=r.strictUnknown;get('preference').value=r.requiredTags[0]||'';
      for (const [id,values] of [['categories',r.requiredCategories],['exclusions',r.exclusions]]) for(const option of get(id).options) option.selected=values.includes(option.value);
      results.replaceChildren();status.textContent='Plan imported. Choose Find plan to calculate.';
    } catch(error) {status.textContent=error.message;} finally {event.target.value='';}
  });
}
