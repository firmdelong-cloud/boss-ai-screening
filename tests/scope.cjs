const assert = require('node:assert/strict')
const {state, targets, unchanged} = require('../extension/inline_scope.js')
const all = Array.from({length:15}, (_,i)=>({key:'k'+i, stamp:'v'+i, eligible:true}))
const visible = [all[0], all[2], all[3]]
const ids = rows => rows.map(row=>row.key)
assert.deepEqual(ids(targets(visible)), ['k0','k2','k3'])
assert.deepEqual(ids(targets(visible,{only:'k2'})), ['k2'])
assert.deepEqual(targets(visible,{only:'k1'}), [])
const before = visible.map(({key,stamp})=>({key,stamp}))
assert.equal(unchanged(before,[...all,{key:'k15',stamp:'new'}]),true)
assert.equal(unchanged(before,all.slice(1)),false)
assert.equal(unchanged(before,[...all,all[0]]),false)
all[0].r={ai_status:'AI_COMPLETED',match_score:0}
all[2].r={ai_status:'AI_FAILED'}
assert.equal(state(all[0]),'done')
assert.deepEqual(ids(targets(visible,{retry:true})),['k2'])
assert.deepEqual(ids(targets(visible)),['k3'])
assert.deepEqual(targets(visible,{busy:new Set(['k3'])}),[])
assert.deepEqual(targets([{...all[3],uncertain:true}]),[])
all[3].eligible=false
assert.equal(state(all[3]),'skip')
assert.deepEqual(targets(visible),[])
all[3].stamp='changed'
assert.equal(unchanged(before,all),false)