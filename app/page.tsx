import Link from 'next/link'
import {db,checked,user} from '../lib/db'
import {LeagueTable} from './components'
import type {LeagueRow} from '../lib/model'

export const dynamic='force-dynamic'

export default async function Home() {
  const client=db()
  async function list(state:string) {
    const rows=checked(await client.rpc('league_list',{uid:null,filters:{state},offset_rows:0})) as LeagueRow[]
    return rows.slice(0,8)
  }
  const [me,running,upcoming]=await Promise.all([user(),list('running'),list('upcoming')])
  return <>
    <h1>AtLeague</h1>
    <p>AtCoderのコンテストに参加し、平均Perfや成長倍率など、選んだルールで競うリーグです。</p>
    <div className="fields">
      <Link className="button primary" href="/leagues">公開リーグを探す</Link>
      <Link className="button" href="/leagues/new">リーグを作成</Link>
    </div>
    {!me&&<p className="hint">公開リーグの順位表は誰でも見られます。参加・作成するには、<Link href="/account">Googleでログイン</Link>してAtCoder IDを連携してください。</p>}
    <h2>開催中の公開リーグ</h2>
    {running.length?<LeagueTable rows={running}/>:<p>現在開催中の公開リーグはありません。</p>}
    <h2>開催予定の公開リーグ</h2>
    {upcoming.length?<LeagueTable rows={upcoming}/>:<p>開催予定の公開リーグはありません。</p>}
  </>
}
