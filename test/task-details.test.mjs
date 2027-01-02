import test from 'node:test'
import assert from 'node:assert/strict'
import {citySelection} from '../public/bridge.js'
import {checkTask,describeTask} from '../public/task-details.js'
import {siteChange} from '../lib/website.js'
const day='2027-01-02'
const row={id:'a',listName:'General',name:'Call vendor',due:day,done:false}
test('Arrival condition overrides list without recording a city',()=>{
 const task={...row,arrivalCity:'New York'}
 assert.deepEqual(citySelection([task],'Philadelphia','here',day).tasks,[])
 assert.deepEqual(citySelection([task],'New York','here',day).tasks,[task])
 assert.equal(task.listName,'General')
})
test('Time, category and priority stay separate from a push notification',()=>{
 const high={...row,priority:'high',category:'Work',dueTime:'10:30'}
 assert.equal(citySelection([row,high],'Philadelphia','here',day).tasks[0],high)
 assert.match(describeTask(high),/10:30 ET · high priority · Work/)
 assert.doesNotThrow(()=>checkTask(row))
 for(const patch of [{dueTime:'24:00'},{due:'',repeat:'daily'},{due:'2027-03-14',dueTime:'02:30'},{priority:'urgent'},{category:2},{repeat:'unknown'},{arrivalCity:'somewhere'}])
  assert.throws(()=>checkTask({...row,...patch}))
})
test('No second add with a new reference and no edit from stale data',async()=>{
 const input={ref:'test-ref',revision:7,action:'add_task',explicitOwnerRequest:true,changes:{name:row.name,listName:row.listName,due:day}}
 const run=async op=>{assert.equal(op,'website_read');return {revision:7,body:{tasks:[row],taskListNames:['General'],profile:'',lists:[]}}}
 await assert.rejects(siteChange(input,run),/matching open/)
 await assert.rejects(siteChange({...input,revision:6,action:'edit_task',target:'a'},run),/revision/)
})
