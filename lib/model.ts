export const states: Record<string,string> = {running:'開催中',upcoming:'開催予定',pending:'集計確定待ち',finished:'終了済み'}
export const memberStates: Record<string,string> = {active:'参加中',withdrawn:'途中棄権',removed:'除名'}
export const visibility: Record<string,string> = {public:'公開',unlisted:'限定公開',private:'非公開'}
export const types = ['ABC','ARC','AGC']
export const jst = (value: string) => new Intl.DateTimeFormat('ja-JP',{timeZone:'Asia/Tokyo',dateStyle:'medium',timeStyle:'short'}).format(new Date(value))
export const jstInput = (value:string) => new Date(Date.parse(value)+32400000).toISOString().slice(0,16)
export const color = (value:number|null) => value===null ? '#555' : ['#808080','#804000','#008000','#00C0C0','#0000FF','#C0C000','#FF8000','#FF0000'][Math.min(7,Math.max(0,Math.floor(value/400)))]
export type LeagueRow = { owned?:boolean;id:string;name:string;start_at:string;end_at:string;types:string[];min_rating:number|null;max_rating:number|null;max_members:number;state:string;participants:number }
export type League = LeagueRow & { description:string;visibility:string;min_contest_count:number;owner_id:string;finalized_at:string|null }
export type Member = { user_id:string;username:string;rating:number|null;status:string;rating_at_join:number|null;joined_at:string;withdrawn_at:string|null;removed_at:string|null }
export type Contest = {contest_slug:string;contest_name:string;start_at:string;end_at:string;contest_type:string}
export type Performance = {user_id:string;contest_slug:string;performance:number;contest_rank:number;old_rating:number;new_rating:number;is_rated:boolean}
export type Audit = {id:number;action:string;target_user_id:string;actor:string;target:string;reason:string|null;created_at:string}
export type Detail = { league:League;owner:string;is_owner:boolean;participants:number;membership:string|null;state:string;data:null|{
  members:Member[];contests:Contest[];performances:Performance[];last_sync:string|null;
  history:Audit[];
  ranks?:{user_id:string;final_rank:number|null;performance_sum:number;contest_count:number}[]
} }
export function rankings(members:Member[], performances:Performance[], contests:Contest[], minimum:number) {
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
    return {...m,scores,sum,count,average:count?sum/count:null,rank:null as number|null,eligible:m.status==='active'&&count>=minimum}
  })
  const compare = (a:typeof rows[number], b:typeof rows[number]) => {
    const diff = BigInt(b.sum)*BigInt(a.count)-BigInt(a.sum)*BigInt(b.count)
    return diff>0n?1:diff<0n?-1:0
  }
  rows.sort((a,b)=>Number(b.eligible)-Number(a.eligible)||Number(b.count>0)-Number(a.count>0)||compare(a,b)||a.username.localeCompare(b.username))
  let previous: typeof rows[number] | undefined
  rows.forEach((row,i)=>{
    if (row.eligible) row.rank=previous && compare(previous,row)===0?previous.rank:i+1
    previous=row
  })
  return rows
}
