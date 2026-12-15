import Link from 'next/link'
import {db,checked} from '../lib/db'
import {LeagueTable} from './components'
import type {LeagueRow} from '../lib/model'
export const dynamic='force-dynamic'
export default async function Home() {
  const client=db()
  const [running,upcoming]=await Promise.all(['running','upcoming'].map(async state=>checked(await client.rpc('league_list',{uid:null,filters:{state},offset_rows:0})) as LeagueRow[]))
  return <><h1>AtLeague</h1><p>AtCoderのコンテストに参加し、期間中の平均パフォーマンスを競うリーグです。</p><div className="fields"><Link href="/leagues">公開リーグを検索</Link><Link className="button primary" href="/leagues/new">リーグを作成</Link></div><h2>開催中の公開リーグ</h2><LeagueTable rows={running.slice(0,8)}/><h2>開催予定の公開リーグ</h2><LeagueTable rows={upcoming.slice(0,8)}/></>
}
