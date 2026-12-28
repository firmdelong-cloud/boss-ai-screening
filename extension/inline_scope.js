(() => {
  function state(row, busy = new Set()) {
    if (busy.has(row.key)) return 'busy'
    if (row.uncertain) return 'uncertain'
    if (row.eligible === false || row.r?.local_keyword_status === 'KEYWORD_NOT_MATCHED') return 'skip'
    if (row.r?.ai_status === 'AI_COMPLETED') return 'done'
    if (row.r?.ai_status === 'AI_FAILED') return 'fail'
    return 'todo'
  }
  function targets(visible,{retry=false,only=null,busy=new Set()}={}) {
    return visible.filter(row=>row.eligible === true &&
      (only===null || only===row.key) && state(row,busy)===(retry?'fail':'todo'))
  }
  function unchanged(frozen,rows) {
    const live=new Map(rows.map(row=>[row.key,row.stamp]))
    return frozen.length>0 && live.size===rows.length &&
      new Set(frozen.map(row=>row.key)).size===frozen.length &&
      frozen.every(row=>live.has(row.key) && live.get(row.key)===row.stamp)
  }
  const api={state,targets,unchanged}
  if(typeof module==='object' && module.exports) module.exports=api
  else globalThis.BossInlineScope=api
})()