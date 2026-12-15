'use client'
import {useMemo,useState} from 'react'
import {CartesianGrid,Line,LineChart,ResponsiveContainer,Tooltip,XAxis,YAxis} from 'recharts'
import {formatScore,methods,type Method} from '../../../lib/scoring'
import {rankings,type Audit,type Contest,type Member,type Performance} from '../../../lib/model'
export default function Chart({members,contests,performances,minimum,method,history}:{members:Member[];contests:Contest[];performances:Performance[];minimum:number;method:Method;history:Audit[]}) {
 const [hidden,setHidden]=useState<string[]>([])
 const [highlighted,setHighlighted]=useState<string|null>(null)
 const lines=members.map((member,i)=>({member,stroke:'hsl('+((i*137.5)%360)+' 65% 40%)'}))
 const visible=lines.filter(({member})=>!hidden.includes(member.user_id))
 const focused=visible.find(({member})=>member.user_id===highlighted)
 const ordered=focused?[...visible.filter(line=>line!==focused),focused]:visible
 const points=useMemo(()=>contests.map((c,i)=>{
   const point:Record<string,string|number|null>={contest:c.contest_slug}
   const statuses = new Map<string,string>()
   for (const event of history) {
    if (Date.parse(event.created_at)>Date.parse(c.end_at)) continue
    statuses.set(event.target_user_id,event.action==='remove'?'removed':event.action==='withdraw'?'withdrawn':'active')
   }
   const atContest=members.map(m=>({...m,changes:m.changes?.filter(change=>Date.parse(change.at)<=Date.parse(c.end_at)),status:statuses.get(m.user_id)??'active'}))
   for(const r of rankings(atContest,performances,contests.slice(0,i+1),minimum,method)){
    point[r.user_id]=r.rank
    point[r.user_id+'_score']=r.score
   }
   return point
 }),[members,contests,performances,minimum,method,history])
 if (!contests.length||!members.length) return <p>表示できる順位推移はありません。</p>
 return <>
   <fieldset className="chart-legend">
     <legend>表示する競技者</legend>
     {lines.map(({member:m,stroke})=><label key={m.user_id}
       onPointerEnter={()=>setHighlighted(m.user_id)} onPointerLeave={()=>setHighlighted(null)}
       onFocus={()=>setHighlighted(m.user_id)} onBlur={()=>setHighlighted(null)}>
       <input type="checkbox" checked={!hidden.includes(m.user_id)}
         onChange={({currentTarget:{checked}})=>setHidden(ids=>checked?ids.filter(id=>id!==m.user_id):[...ids,m.user_id])}/>
       <span className="chart-line-swatch" aria-hidden="true" style={{backgroundColor:stroke}}/>
       {m.username}
     </label>)}
   </fieldset>
   <div style={{width:'100%',height:380}}>
     <ResponsiveContainer>
       <LineChart data={points}>
         <CartesianGrid stroke="#e1e5e9"/>
         <XAxis dataKey="contest"/>
         <YAxis reversed allowDecimals={false} domain={[1,Math.max(members.length,2)]}/>
         <Tooltip content={({active,payload,label})=>active&&payload?.length?<div className="notice">
           <b>{label}</b>
           {payload.map(p=><div key={String(p.dataKey)}>
             <span className="chart-line-swatch" aria-hidden="true" style={{backgroundColor:p.color}}/>
             <strong>{p.name}</strong> {p.value}位 ／ {methods[method]} {formatScore(method,p.payload[String(p.dataKey)+'_score'])}
           </div>)}
         </div>:null}/>
         {ordered.map(({member:m,stroke})=><Line key={m.user_id} name={m.username} dataKey={m.user_id} stroke={stroke}
           strokeWidth={focused?.member.user_id===m.user_id?3:1.5}
           opacity={focused&&focused.member.user_id!==m.user_id?0.2:1}
           isAnimationActive={false} connectNulls={false}/>)}
       </LineChart>
     </ResponsiveContainer>
   </div>
 </>
}
