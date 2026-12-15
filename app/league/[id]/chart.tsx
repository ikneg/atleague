'use client'
import {useMemo,useState} from 'react'
import {CartesianGrid,Line,LineChart,ResponsiveContainer,Tooltip,XAxis,YAxis} from 'recharts'
import {formatScore,methods,type Method} from '../../../lib/scoring'
import {rankings,type Audit,type Contest,type Member,type Performance} from '../../../lib/model'
export default function Chart({members,contests,performances,minimum,method,history}:{members:Member[];contests:Contest[];performances:Performance[];minimum:number;method:Method;history:Audit[]}) {
 const [hidden,setHidden]=useState<string[]>([])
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
 return <><fieldset><legend>表示する競技者</legend>{members.map(m=><label key={m.user_id}><input type="checkbox" checked={!hidden.includes(m.user_id)} onChange={e=>setHidden(e.target.checked?hidden.filter(id=>id!==m.user_id):[...hidden,m.user_id])}/>{m.username}</label>)}</fieldset>
 <div style={{width:'100%',height:380}}><ResponsiveContainer><LineChart data={points}><CartesianGrid stroke="#e1e5e9"/><XAxis dataKey="contest"/><YAxis reversed allowDecimals={false} domain={[1,Math.max(members.length,2)]}/><Tooltip content={({active,payload,label})=>active&&payload?.length?<div className="notice"><b>{label}</b>{payload.map(p=><div key={String(p.dataKey)}>{p.name} {p.value}位 ／ {methods[method]} {formatScore(method,p.payload[String(p.dataKey)+'_score'])}</div>)}</div>:null}/>{members.map((m,i)=>!hidden.includes(m.user_id)&&<Line key={m.user_id} name={m.username} dataKey={m.user_id} stroke={'hsl('+((i*137.5)%360)+' 65% 40%)'} isAnimationActive={false} connectNulls={false}/>)}</LineChart></ResponsiveContainer></div></>
}
