import {atcoderTopPercent} from './atcoder-percentile'
import {needsBaseline,type Method} from './scoring'
export const states: Record<string,string> = {running:'開催中',upcoming:'開催予定',pending:'集計確定待ち',finished:'終了済み'}
export const memberStates: Record<string,string> = {active:'参加中',withdrawn:'途中棄権',removed:'除名'}
export const visibility: Record<string,string> = {public:'公開',unlisted:'限定公開',private:'非公開'}
export const types = ['ABC','ARC','AGC']
export const jst = (value: string) => new Intl.DateTimeFormat('ja-JP',{timeZone:'Asia/Tokyo',dateStyle:'medium',timeStyle:'short'}).format(new Date(value))
export const jstInput = (value:string) => new Date(Date.parse(value)+32400000).toISOString().slice(0,16)
export const color = (value:number|null) => value===null ? '#555' : ['#808080','#804000','#008000','#00C0C0','#0000FF','#C0C000','#FF8000','#FF0000'][Math.min(7,Math.max(0,Math.floor(value/400)))]
export type LeagueRow = { scoring?:Method; owned?:boolean;id:string;name:string;start_at:string;end_at:string;types:string[];min_rating:number|null;max_rating:number|null;max_members:number;state:string;participants:number }
export type League = LeagueRow & { description:string;visibility:string;min_contest_count:number;owner_id:string;finalized_at:string|null }
export type Member = {start_rating?:number|null;changes?:{at:string;rating:number}[]|null; user_id:string;username:string;rating:number|null;status:string;rating_at_join:number|null;joined_at:string;withdrawn_at:string|null;removed_at:string|null }
export type Contest = {contest_slug:string;contest_name:string;start_at:string;end_at:string;contest_type:string}
export type Performance = {user_id:string;contest_slug:string;performance:number;contest_rank:number;old_rating:number;new_rating:number;is_rated:boolean}
export type Audit = {id:number;action:string;target_user_id:string;actor:string;target:string;reason:string|null;created_at:string}
export type Detail = { league:League;owner:string;is_owner:boolean;participants:number;membership:string|null;state:string;data:null|{
  members:Member[];contests:Contest[];performances:Performance[];last_sync:string|null;
  history:Audit[];
  ranks?:{user_id:string;final_rank:number|null;score?:number|null;growth_basis?:string|null;performance_sum:number;contest_count:number}[]
} }
export function rankings(members:Member[], performances:Performance[], contests:Contest[], minimum:number, method:Method='average') {
  const allowed = new Set(contests.map(c=>c.contest_slug))
  const results = new Map<string,Map<string,Performance>>()
  for (const p of performances) {
    if (!p.is_rated || !allowed.has(p.contest_slug)) continue
    if (!results.has(p.user_id)) results.set(p.user_id,new Map())
    results.get(p.user_id)!.set(p.contest_slug,p)
  }
  const rows = members.map(m=>{
    const scores = results.get(m.user_id) ?? new Map<string,Performance>()
    const sum = [...scores.values()].reduce((s,p)=>s+p.performance,0)
    const count = scores.size
    const average=count?sum/count:null
    const endRating=m.changes?.at(-1)?.rating??m.start_rating
    return {...m,scores,sum,count,average,endRating,score:average,rank:null as number|null,
      eligible:m.status==='active'&&count>=minimum}
  })
  const active=rows.filter(r=>r.status==='active')
  const rated=active.filter(r=>r.start_rating!=null)
  for (const r of rows) {
    if (!r.count) continue
    const entries=[...r.scores.values()]
    if (needsBaseline(method)&&r.start_rating==null) {
      r.score=null
    } else if (method==='difference') {
      r.score=r.average!-r.start_rating!
    } else if (method==='penalty') {
      r.score=entries.map(p=>20**((r.start_rating!-p.performance)/100)).sort((a,b)=>a-b).reduce((a,b)=>a+b,0)
    } else if (method==='top5') {
      const best=entries.map(p=>p.performance).sort((a,b)=>b-a).slice(0,5)
      r.score=best.reduce((sum,p)=>sum+p,0)/best.length
    } else if (method==='finalRating') {
      r.score=r.endRating??null
    } else if (method==='exponentialTop12') {
      const best=entries.map(p=>p.performance).sort((a,b)=>b-a).slice(0,12)
      r.score=best.reduce((sum,p)=>sum+1000*2**(p/400),0)
    } else if (method==='exponential') {
      r.score=entries.reduce((sum,p)=>sum+100*2**((p.performance-1200)/400),0)/r.count
    } else if (method==='growth') {
      if (r.start_rating==null || r.endRating==null || r.status!=='active') r.score=null
      else {
        const start=atcoderTopPercent(r.start_rating)
        const end=atcoderTopPercent(r.endRating)
        r.score=Math.round(start/end*1e9)/1e9
      }
    } else if (method==='points'||method==='handicap') {
      let total=0
      for (const p of entries) {
        if (method==='points') total++
        for (const opponent of method==='points'?active:rated) {
          if (opponent.user_id===r.user_id) continue
          const other=opponent.scores.get(p.contest_slug)
          if (!other) continue
          const won=p.contest_rank<other.contest_rank
          if (method==='points') total+=Number(won)
          else {
            const actual=won?1:p.contest_rank===other.contest_rank?0.5:0
            const expected=1/(1+10**((opponent.start_rating!-r.start_rating!)/400))
            total+=actual-expected
          }
        }
      }
      r.score=total
    }
    if (r.score===null) r.eligible=false
    else if (method==='exponential'||method==='exponentialTop12'||method==='handicap') r.score=Math.round(r.score*1e9)/1e9
  }
  const compare = (a:typeof rows[number], b:typeof rows[number]) => {
    if (a.score===null || b.score===null) return Number(a.score===null)-Number(b.score===null)
    if (method==='penalty') return a.score-b.score
    if (method!=='average') return b.score-a.score
    const diff = BigInt(b.sum)*BigInt(a.count)-BigInt(a.sum)*BigInt(b.count)
    return diff>0n?1:diff<0n?-1:0
  }
  rows.sort((a,b)=>Number(b.eligible)-Number(a.eligible)||compare(a,b)||a.username.localeCompare(b.username))
  let previous: typeof rows[number] | undefined
  rows.forEach((row,i)=>{
    if (row.eligible) row.rank=previous && compare(previous,row)===0?previous.rank:i+1
    previous=row
  })
  return rows
}
