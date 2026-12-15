import {cookies} from 'next/headers'
import {accountAction,issue,verify} from '../actions'
import {checked,db,user} from '../../lib/db'
import {LeagueTable} from '../components'
import {color,type LeagueRow} from '../../lib/model'
export const dynamic='force-dynamic'
export default async function Account({searchParams}:{searchParams:Promise<{message?:string;recovery?:string;page?:string}>}) {
  const [me,q,jar]=await Promise.all([user(),searchParams,cookies()])
  const client=db()
  const mine=me?checked(await client.from('profiles').select('atcoder_username,current_rating').eq('auth_user_id',me.id).maybeSingle()):null
  const proof=jar.get('atl-proof')?.value
  const page=/^\d{1,5}$/.test(q.page??'')?Math.max(1,Number(q.page)):1
  const leagues=mine&&me?checked(await client.rpc('league_list',{uid:me.id,filters:{},offset_rows:(page-1)*20,own:true})) as LeagueRow[]:[]
  return <><h1>{me?'マイページ':'ログイン・新規登録'}</h1>{q.message&&<p role="status" className="notice">{q.message}</p>}
  {me?<>{mine?<><p>連携済みAtCoder ID {mine.atcoder_username} ／ 現在のレート <b style={{color:color(mine.current_rating)}}>{mine.current_rating??'—'}</b></p><h2>作成したリーグ</h2><LeagueTable rows={leagues.slice(0,20).filter(row=>row.owned)}/><h2>参加したリーグ</h2>{[['upcoming','開催予定'],['running','開催中'],['pending','集計確定待ち'],['finished','終了済み']].map(([state,label])=><section key={state}><h3>{label}</h3><LeagueTable rows={leagues.slice(0,20).filter(row=>row.state===state&&!row.owned)}/></section>)}<div className="fields">{page>1&&<a href={'?page='+(page-1)}>前へ</a>}{leagues.length>20&&<a href={'?page='+(page+1)}>次へ</a>}</div></>:<>
  <h2>AtCoderアカウントの本人確認</h2><form action={issue} className="fields"><label>AtCoder ID<input name="username" required/></label><button>認証コードを発行</button></form>
  {proof&&<><p><a href="https://atcoder.jp/settings">AtCoderの設定</a>で「所属」欄に次のコードを記載し、30分以内に確認してください。確認後はコードを削除できます。</p><p><code>{proof}</code></p><form action={verify}><button>本人確認</button></form></>}</>}
  <h2>アカウント設定</h2><form action={accountAction} className="fields"><label>新しいパスワード<input name="password" type="password" autoComplete="new-password" minLength={8} required/></label><button name="mode" value="password">パスワード更新</button></form><form action={accountAction}><button name="mode" value="logout">ログアウト</button></form></>:<>
  <form action={accountAction} className="stack"><label>メールアドレス<input name="email" type="email" required autoComplete="email"/></label><label>パスワード<input name="password" type="password" required minLength={8}/></label><div className="fields"><button name="mode" value="login">ログイン</button><button name="mode" value="signup">新規登録</button></div></form>
  <h2>パスワードリセット</h2><form action={accountAction} className="fields"><label>登録メールアドレス<input name="email" type="email" required/></label><button name="mode" value="reset">再設定メールを送る</button></form></>}
  </>
}
