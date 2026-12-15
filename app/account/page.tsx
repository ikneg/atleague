import {redirect} from 'next/navigation'
import {accountPath,leagueDestination} from '../../lib/account'
import Link from 'next/link'
import {cookies} from 'next/headers'
import {accountAction,issue,verify} from '../actions'
import {checked,db,user} from '../../lib/db'
import {LeagueTable} from '../components'
import {color,states,type LeagueRow} from '../../lib/model'
import SubmitButton from './submit-button'

export const dynamic='force-dynamic'

function AccessForm({mode,next}: {mode:string;next:string}) {
  const signup=mode==='signup'
  const reset=mode==='reset'
  return <>
    {next&&!reset&&<p>{next==='/leagues/new'?'リーグの作成':'このリーグへの参加'}にはログインとAtCoder IDの連携が必要です。</p>}
    {signup&&<p>AtLeague用のメールアドレスとパスワードを登録してください。確認メールを開くと、AtCoder IDの連携に進めます。</p>}
    {reset&&<p>登録したメールアドレスに再設定用のリンクを送ります。</p>}
    <form key={mode} action={accountAction} className="stack">
      <input type="hidden" name="mode" value={mode}/>
      <input type="hidden" name="next" value={next}/>
      <label>メールアドレス<input name="email" type="email" required autoComplete="email"/></label>
      {!reset&&<label>パスワード{signup&&'（8文字以上）'}
        <input name="password" type="password" required minLength={signup?8:undefined} autoComplete={signup?'new-password':'current-password'}/>
      </label>}
      <SubmitButton label={reset?'再設定メールを送る':signup?'登録して確認メールを送る':'ログイン'}/>
    </form>
    {mode==='login'?<>
      <Link href={accountPath(next,'reset')}>パスワードを忘れた方</Link>
      <p className="switch-mode">初めての方は <Link href={accountPath(next,'signup')}>新規登録</Link></p>
    </>:<p className="switch-mode">
      {signup&&'すでに登録済みの方は '}<Link href={accountPath(next)}>{signup?'ログイン':'ログインに戻る'}</Link>
    </p>}
  </>
}

function PasswordForm() {
  return <form action={accountAction} className="fields">
    <input type="hidden" name="mode" value="password"/>
    <label>新しいパスワード（8文字以上）<input name="password" type="password" autoComplete="new-password" minLength={8} required/></label>
    <SubmitButton label="パスワードを更新"/>
  </form>
}

function Verification({proof,next}: {proof?:string;next:string}) {
  return <>
    <h2>AtCoder IDの連携</h2>
    <p>リーグへの参加・作成には、AtCoderアカウントの本人確認が必要です。</p>
    <form action={issue} className="fields">
      <input type="hidden" name="next" value={next}/>
      <label>AtCoder ID<input name="username" required/></label>
      <SubmitButton label={proof?'コードを再発行':'認証コードを発行'}/>
    </form>
    {proof&&<>
      <p className="notice"><code>{proof}</code></p>
      <ol className="steps">
        <li>上のコードをコピーし、<a href="https://atcoder.jp/settings" target="_blank" rel="noopener noreferrer">AtCoderの設定（別タブ）</a>を開きます。</li>
        <li>「所属」欄にコードを貼り付けて保存します。ほかの文字とは空白で区切ってください。</li>
        <li>発行から30分以内にこの画面に戻り、本人確認を完了します。確認後はコードを削除できます。</li>
      </ol>
      <form action={verify}><input type="hidden" name="next" value={next}/><SubmitButton label="本人確認を完了する"/></form>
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

type Query={next?:string;message?:string;recovery?:string;page?:string;mode?:string}
export default async function Account({searchParams}:{searchParams:Promise<Query>}) {
  const [me,q,jar]=await Promise.all([user(),searchParams,cookies()])
  const next=leagueDestination(q.next)
  const notice=q.message&&<p role="status" className="notice">{q.message}</p>
  if (!me && (q.mode==='confirm'||q.mode==='reset-sent')) {
    const signup=q.mode==='confirm'
    return <section className="access">
      <h1>{signup?'確認メールを開いてください':'再設定メールをご確認ください'}</h1>
      <p>{signup?'メール内のリンクをこのブラウザで開くと、AtCoder IDの連携に進めます。':'登録済みのアドレスに届くリンクをこのブラウザで開き、新しいパスワードを設定してください。'}</p>
      <p className="hint">届かない場合は迷惑メールフォルダを確認し、時間をおいてから再度お試しください。</p>
      <p><Link href={accountPath(next,signup?'signup':'reset')}>メールアドレスを入力し直す</Link></p>
      <Link href={accountPath(next)}>ログインへ戻る</Link>
    </section>
  }
  if (!me) {
    const mode=q.mode==='signup'||q.mode==='reset'?q.mode:'login'
    return <section className="access">
      <h1>{mode==='signup'?'新規登録':mode==='reset'?'パスワード再設定':'ログイン'}</h1>
      {notice}<AccessForm mode={mode} next={next}/>
    </section>
  }
  if (q.recovery==='1') return <>
    <h1>パスワード再設定</h1>{notice}<PasswordForm/><Link href="/account">マイページへ戻る</Link>
  </>

  const client=db()
  const mine=checked(await client.from('profiles').select('atcoder_username,current_rating').eq('auth_user_id',me.id).maybeSingle())
  if (mine&&next) redirect(next)
  const page=/^\d{1,5}$/.test(q.page??'')?Math.max(1,Number(q.page)):1
  const leagues=mine?checked(await client.rpc('league_list',{uid:me.id,filters:{},offset_rows:(page-1)*20,own:true})) as LeagueRow[]:[]
  return <>
    <h1>マイページ</h1>{notice}
    {mine?<><p>連携済みAtCoder ID {mine.atcoder_username} ／ 現在のレート <b style={{color:color(mine.current_rating)}}>{mine.current_rating??'—'}</b></p>
      <MyLeagues leagues={leagues} page={page}/>
    </>:<Verification next={next} proof={jar.get('atl-proof')?.value}/>}
    <h2>アカウント設定</h2>
    <details><summary>パスワードを変更</summary><PasswordForm/></details>
    <form action={accountAction}><button name="mode" value="logout">ログアウト</button></form>
  </>
}
