import Link from 'next/link'
import {db,checked} from '../../lib/db'
import {states,types,type LeagueRow} from '../../lib/model'
import {LeagueTable} from '../components'
type Query=Record<string,string|undefined>
export const dynamic='force-dynamic'
export default async function Search({searchParams}:{searchParams:Promise<Query>}) {
  const q=await searchParams
  const filters:Query={name:typeof q.name==='string'?q.name.slice(0,100):undefined}
  for (const key of ['rating','members']) if (/^\d{1,8}$/.test(q[key]??'')) filters[key]=q[key]
  for (const key of ['from','until']) if (/^\d{4}-\d\d-\d\d$/.test(q[key]??'') && Number.isFinite(Date.parse(q[key]!))) filters[key]=q[key]+'T00:00:00+09:00'
  if (types.includes(q.type??'')) filters.type=q.type
  if (Object.hasOwn(states,q.state??'')) filters.state=q.state
  const page=/^\d{1,5}$/.test(q.page??'')?Math.max(1,Number(q.page)):1
  const rows=checked(await db().rpc('league_list',{uid:null,filters,offset_rows:(page-1)*20})) as LeagueRow[]
  const query=new URLSearchParams(Object.entries(q).filter(([key,value])=>key!=='page'&&typeof value==='string') as [string,string][])
  const href=(p:number)=>{query.set('page',String(p));return '/leagues?'+query.toString()}
  return <><h1>公開リーグ検索</h1>
    <p className="hint">条件を空欄にするとすべての公開リーグを表示します。期間を指定すると、その期間と開催日程が重なるリーグを検索できます。</p>
    <form className="fields">
    <label>リーグ名<input name="name" defaultValue={q.name} maxLength={100}/></label>
    <label>開催状態<select name="state" defaultValue={q.state}><option value="">すべて</option>{Object.entries(states).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label>
    <label>検索開始日（JST）<input name="from" type="date" defaultValue={q.from}/></label><label>検索終了日（JST・当日を除く）<input name="until" type="date" defaultValue={q.until}/></label>
    <label>自分のレート<input name="rating" type="number" min={0} defaultValue={q.rating}/></label>
    <label>対象コンテスト<select name="type" defaultValue={q.type}><option value="">すべて</option>{types.map(type=><option key={type}>{type}</option>)}</select></label>
    <label>参加人数の下限<input name="members" type="number" min={0} defaultValue={q.members}/></label><button className="primary">検索</button><Link href="/leagues">条件をクリア</Link></form>
    <h2>検索結果</h2><LeagueTable rows={rows.slice(0,20)}/>{(page>1||rows.length>20)&&<div className="fields">{page>1&&<Link href={href(page-1)}>前へ</Link>}<span>{page}ページ</span>{rows.length>20&&<Link href={href(page+1)}>次へ</Link>}</div>}</>
}
