module.exports=async sw=>{ await sw.evaluate(()=>{self.testRequests=[]; self.fetch=async (url,opts)=>{
 const item=JSON.parse(JSON.parse(opts.body).messages[1].content).candidates[0]; testRequests.push(item);if(self.deny){return new Response("{}",{status:401})}
 const high=item.skill_tags.includes('直通车')
 const answer=await BossAIPrescreen.makeFakeProvider(high?{}:{decision:'CONTACTABLE',match_score:34,score_breakdown:{requirement_match:10,experience_match:10,skill_match:8,evidence_quality:4,information_completeness:2}}).prescreen({candidates:[item]})
 Object.assign(answer.results[0],{reason:high?'有天猫店铺运营经验，明确提及直通车投放和复盘。可进一步核实投放体量和实际产出。':'有店铺活动经验，尚未说明是否独立负责投放。',evidence:high?['匹配：天猫运营','匹配：直通车']:['匹配：淘宝运营'],communication_directions:['请举例说明一次投放调整前后的效果。'],confirmation_points:['确认月度投放预算及个人职责。']})
 return new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{content:JSON.stringify(answer)}}]}),{status:200})
 }})
}
