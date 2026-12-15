import {redirect} from 'next/navigation'
import {leagueDestination} from '../../lib/account'
import Link from 'next/link'
import {cookies} from 'next/headers'
import {googleLogin,logout,issue,verify} from '../actions'
import {checked,db,user,pendingVerification} from '../../lib/db'
import {LeagueTable} from '../components'
import {color,jst,states,type LeagueRow} from '../../lib/model'
import SubmitButton from './submit-button'

export const dynamic='force-dynamic'

async function Verification({uid,proof,next}: {uid:string;proof?:string;next:string}) {
  const pending=proof?await pendingVerification(uid,proof):null
  const issueForm=<form action={issue} className="fields">
    <input type="hidden" name="next" value={next}/>
    <label>AtCoder ID<input name="username" defaultValue={pending?.username} required/></label>
    <SubmitButton label={pending?'コードを再発行':'認証コードを発行'}/>
  </form>
  return <>
    <h2>AtCoder IDの連携</h2>
    {!pending?<>
      <p>リーグへの参加・作成には、AtCoderアカウントの本人確認が必要です。</p>
      {issueForm}
    </>:<>
      <p>連携先のAtCoder ID　<strong>{pending.username}</strong>（再入力は不要です）</p>
      <p className="notice"><code>{pending.code}</code></p>
      <p className="hint">有効期限　{jst(pending.expiresAt)}（日本時間）</p>
      <ol className="steps">
        <li>上のコードをコピーし、<a href="https://atcoder.jp/settings" target="_blank" rel="noopener noreferrer">AtCoderの設定（別タブ）</a>を開きます。</li>
        <li>「所属」にコードを貼り付けて保存します。ほかの文字とは空白で区切ってください。</li>
        <li>この画面に戻り、下の「本人確認を完了する」を押します。</li>
      </ol>
      <form action={verify}>
        <input type="hidden" name="next" value={next}/>
        <SubmitButton key={pending.retryAt} label="本人確認を完了する" wait={pending.wait}/>
      </form>
      <p className="hint">連携が完了したら「所属」からコードを削除できます。</p>
      <details>
        <summary>AtCoder IDを変更・コードを再発行</summary>
        <p>再発行すると今のコードは使えなくなります。</p>
        {issueForm}
      </details>
    </>}
  </>
}

function MyLeagues({leagues,page}: {leagues:LeagueRow[];page:number}) {
  const visible=leagues.slice(0,20)
  const owned=visible.filter(row=>row.owned)
  const joined=visible.filter(row=>!row.owned)
  return <>
    <div className="fields">
      <Link className="button primary" href="/leagues">公開リーグを探す</Link>
      <Link className="button" href="/leagues/new">リーグを作成</Link>
    </div>
    {!visible.length&&<p>{page===1?'作成・参加したリーグがここに表示されます。':'このページにリーグはありません。'}</p>}
    {owned.length>0&&<><h2>作成したリーグ</h2><LeagueTable rows={owned}/></>}
    {joined.length>0&&<><h2>参加したリーグ</h2>
      {['upcoming','running','pending','finished'].map(state=>{
        const rows=joined.filter(row=>row.state===state)
        return rows.length>0&&<section key={state}><h3>{states[state]}</h3><LeagueTable rows={rows}/></section>
      })}
    </>}
    <div className="fields">
      {page>1&&<Link href={'?page='+(page-1)}>前へ</Link>}
      {leagues.length>20&&<Link href={'?page='+(page+1)}>次へ</Link>}
    </div>
  </>
}

type Query={next?:string;message?:string;page?:string}
export default async function Account({searchParams}:{searchParams:Promise<Query>}) {
  const [me,q,jar]=await Promise.all([user(),searchParams,cookies()])
  const next=leagueDestination(q.next)
  const notice=q.message&&<p role="status" className="notice">{q.message}</p>
  if (!me) return <section className="access">
    <h1>ログイン・新規登録</h1>
    {notice}
    <p>初めての方もGoogleアカウントで始められます。</p>
    <form action={googleLogin} className="stack">
      <input type="hidden" name="next" value={next}/>
      <SubmitButton label="Googleでログイン"/>
    </form>
    <p className="hint">リーグの参加・作成には、ログイン後にAtCoder IDの連携が必要です。</p>
  </section>

  const client=db()
  const mine=checked(await client.from('profiles').select('atcoder_username,current_rating').eq('auth_user_id',me.id).maybeSingle())
  if (mine&&next) redirect(next)
  const page=/^\d{1,5}$/.test(q.page??'')?Math.max(1,Number(q.page)):1
  const leagues=mine?checked(await client.rpc('league_list',{uid:me.id,filters:{},offset_rows:(page-1)*20,own:true})) as LeagueRow[]:[]
  return <>
    <h1>マイページ</h1>{notice}
    {mine?<><p>連携済みAtCoder ID {mine.atcoder_username} ／ 現在のレート <b style={{color:color(mine.current_rating)}}>{mine.current_rating??'—'}</b></p>
      <MyLeagues leagues={leagues} page={page}/>
    </>:<Verification uid={me.id} next={next} proof={jar.get('atl-proof')?.value}/>}
    <h2>アカウント設定</h2>
    <form action={logout}><button>ログアウト</button></form>
  </>
}
