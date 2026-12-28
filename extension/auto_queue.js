// A grant lives in the current page only. Never resume after navigation.
const BossAutoQueue = {
  create({source,filter,people,budget,baseline}){
    if(!Number.isInteger(people)||people<1||people>120||!Number.isInteger(budget)||budget<1||budget>240)return null;
    return {since:Date.now(),source,filter,people,budget,seen:new Set(baseline.flatMap(r=>[r.key,r.identity].filter(Boolean))),used:0,sent:0};
  },
  take(session,rows){
    const left=Math.min(session.people-session.used,session.budget-session.sent);
    const next=[];
    for(const row of rows){
      if(next.length>=left)break;
      if(!row.identity||session.seen.has(row.key)||session.seen.has(row.identity))continue;
      session.seen.add(row.key);session.seen.add(row.identity);
      next.push(row);
    }
    session.used+=next.length;
    return next;
  }
};
