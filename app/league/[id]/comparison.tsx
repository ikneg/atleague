import 'server-only'
import {unstable_cache} from 'next/cache'
import {withRatings} from '../../../lib/comparison'
import ComparisonTable from './comparison-table'
import {rankings,type Detail} from '../../../lib/model'
import {descriptions,methodKeys,methods} from '../../../lib/scoring'
import {atcoder,history,pause,userPath} from '../../../supabase/functions/_shared/atcoder'
import {ratingTimeline} from '../../../supabase/functions/_shared/ratings'

const getTimeline=unstable_cache(async (username:string)=>{
  const raw=await atcoder(userPath(username)+'/history/json')
  return ratingTimeline(history(JSON.parse(raw)))
},['league-comparison-history'],{revalidate:300})

export default async function Comparison({detail}:{detail:Detail}) {
  const {data,league}=detail
  if (!data) return null
  const members=[...data.members]
  let stopped=false
  for (let i=0;i<members.length&&!stopped;i+=3) {
    if (i) await pause(500)
    await Promise.all(members.slice(i,i+3).map(async (m,index)=>{
      if (m.status!=='active'||(m.start_rating!==undefined&&m.changes)) return
      try {
        const timeline=await getTimeline(m.username)
        members[i+index]=withRatings(m,timeline,league.start_at,league.end_at)
      } catch(error) {
        if (String(error).includes('HTTP 429')) stopped=true
      }
    }))
  }
  const incomplete=members.some(m=>m.status==='active'&&m.start_rating===undefined)
  const columns=methodKeys.map(method=>{
    const rows=rankings(members,data.performances,data.contests,league.min_contest_count,method)
    return {method,rows,lookup:new Map(rows.map(r=>[r.user_id,r]))}
  })
  const current=columns.find(c=>c.method===(league.scoring??'average'))!
  const display=current.rows.filter(r=>r.status==='active').map(row=>({
    name:row.username,count:row.count,start:row.start_rating,end:row.endRating,
    results:columns.map(({method,lookup})=>{
      const r=lookup.get(row.user_id)!
      const delta=row.rank&&r.rank?row.rank-r.rank:0
      return {method,rank:r.rank,score:r.score,delta}
    })
  }))
  return <section>
    <h2>全方式の順位とスコア</h2>
    <p>試算のみです。矢印は「{methods[current.method]}」からの順位変動です。指数ペナルティは小さいほど上位です。</p>
    {incomplete&&<p role="alert" className="notice">取得できないレート履歴があります。開始時レートが必要な方式には、履歴を取得できた参加者の試算を表示します。時間をおいて再読み込みしてください。</p>}
    <ComparisonTable rows={display} current={current.method}/>
    <p className="hint">最低参加回数は{league.min_contest_count}回。開始時レートが必要な方式では未レートの人に順位は付きません。レート履歴の取得結果は5分間キャッシュします。</p>
    <h3>計算方法</h3>
    <p>成長倍率の上位％は<a href="https://atcoder.jp/users/tourist?graph=dist">AtCoder公式のレート分布</a>（2026年12月15日取得）を使った推定値です。</p>
    {columns.map(({method})=><p key={method}><b>{methods[method]}</b>　{descriptions[method]}</p>)}
  </section>
}
