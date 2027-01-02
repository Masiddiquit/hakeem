import {minute} from './time.js'

export const taskChoices={
  priority:['','high','normal','low'],
  repeat:['','daily','weekly','monthly'],
  arrivalCity:['','Philadelphia','New York']
}
export function checkTask(t){
  for(const [key,options] of Object.entries(taskChoices)){
    if(t[key]!==undefined&&!options.includes(t[key]))throw Error('Invalid '+key+'.')
  }
  if(t.category!==undefined&&(typeof t.category!=='string'||t.category!==t.category.trim()||t.category.length>80||/[\x00-\x1f]/.test(t.category)))
    throw Error('Enter a category up to 80 characters.')
  if(t.dueTime!==undefined&&typeof t.dueTime!=='string')throw Error('Use an Eastern time.')
  if((t.repeat||t.dueTime)&&!t.due)throw Error('Choose a due date for a time or repeat schedule.')
  if(t.dueTime)minute(t.due+'T'+t.dueTime)
}
export function describeTask(t){
  return [t.dueTime&&t.dueTime+' ET',t.priority&&t.priority+' priority',t.category,
    t.repeat&&'Repeats '+t.repeat,t.arrivalCity&&'On arrival in '+t.arrivalCity].filter(Boolean).join(' · ')
}
export function priorityOrder(a,b){
  const rank={high:0,normal:1,low:2}
  return (rank[a.priority]??1)-(rank[b.priority]??1)
}
