const check=require("node:assert/strict"),ai=require((process.env.boss||"../extension")+"/ai_prescreen.js");
const id="session-candidate-test";
const item={session_candidate_id:id,decision:"RECOMMEND_CONTACT",match_score:99,reason:"提供了投放和运营相关经历。",evidence:["匹配：运营经历","匹配：广告投放经验"]};
const parts={requirement_match:30,experience_match:"20",skill_match:{score:16,max:20},evidence_quality:"10/10",informationCompleteness:"4分"};
const result=(score_breakdown,over={})=>ai.validateProviderResult({results:[{...item,score_breakdown,...over}]},{candidates:[{session_candidate_id:id}]});
check.equal(result(parts).results[0].match_score,80);
check.equal(result(parts).results[0].decision,'RECOMMEND_CONTACT');
check.equal(result(parts,{evidence:[]}).results[0].decision,'CONTACTABLE');
check.equal(result(JSON.stringify(parts)).results[0].match_score,80);
for(const change of [{requirement_match:44},{experience_match:26},{skill_match:21},{evidence_quality:'10/11'},{informationCompleteness:-1},{skill_match:undefined},{skill_match:10.4},{other:38},{information_completeness:5}])
  check.equal(result({...parts,...change}).ok,false);
check.equal(result(null).ok,false);
check.equal(result(parts,{session_candidate_id:'other'}).ok,false);
check.equal(result(parts,{reason:'fake@example.com'}).ok,false);
console.log('5-item normalization, total, bounds, evidence, IDs, privacy: OK');
