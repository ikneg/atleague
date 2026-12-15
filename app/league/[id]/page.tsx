import {descriptions,formatScore,methods,needsBaseline} from '../../../lib/scoring'
import Comparison from './comparison'
import {appOrigin,accountPath} from '../../../lib/account'
import {userPath} from '../../../supabase/functions/_shared/atcoder'
import Link from 'next/link'
import {notFound} from 'next/navigation'
import {cookies} from 'next/headers'
import {db,checked,user} from '../../../lib/db'
import {color,jst,memberStates,rankings,states,visibility,type Detail} from '../../../lib/model'
import {leagueAction} from '../../actions'
import {LeagueForm} from '../../components'
import ChartLoader from './chart-loader'
import SyncButton from './sync-button'
export const dynamic='force-dynamic'
export const maxDuration=300
export default async function LeaguePage({params,searchParams}:{params:Promise<{id:string}>;searchParams:Promise<{invite?:string;tab?:string;message?:string}>}) {
 const [{id},q,me,jar]=await Promise.all([params,searchParams,user(),cookies()])
 if(!/^[0-9a-f-]{36}$/i.test(id)) notFound()
 const invite=/^[A-Za-z0-9_-]{43}$/.test(q.invite??'')?q.invite!:null
 const detail=checked(await db().rpc('league_detail',{uid:me?.id??null,lid:id,token:invite})) as Detail|null
 if(!detail) notFound()
 const {league:l,data,state}=detail
 const method=l.scoring??'average'
 const legacyGrowth=method==='growth'&&!!data?.ranks?.some(r=>!r.growth_basis)
 const tabs:Record<string,string>={ranking:'順位表',trend:'順位推移',scores:'成績一覧',rules:'ルール',history:'履歴',compare:'集計比較'}
 if(detail.is_owner) tabs.manage='管理'
 const tab=q.tab&&Object.hasOwn(tabs,q.tab)?q.tab:'ranking'
 const destination='/league/'+id+(invite?'?invite='+invite:'')
 const open=state==='upcoming'||state==='running'
 const hidden=(op:string)=><><input type="hidden" name="id" value={id}/><input type="hidden" name="op" value={op}/><input type="hidden" name="invite" value={invite??''}/></>
 const rows=data&&tab==='ranking'?rankings(data.members,data.performances,data.contests,l.min_contest_count,method):[]
 const members=new Map(data?.members.map(m=>[m.user_id,m]))
 const contests=new Map(data?.contests.map(c=>[c.contest_slug,c]))
 const final=new Map(data?.ranks?.map(r=>[r.user_id,r]))
 const inviteCode=detail.is_owner?jar.get('atl-invite')?.value:undefined
 const profileLink=(name:string,rating:number|null)=><a href={'https://atcoder.jp'+userPath(name)} style={{color:color(rating),textDecoration:'underline'}}>{name}</a>
 const rules=<>
   <p>対象 {l.types.join('・')} ／ 順位の集計に必要な参加回数 {l.min_contest_count}回 ／ レート条件 {l.min_rating??'下限なし'} ～ {l.max_rating??'上限なし'}</p>
   <p>開催期間内に始まった対象コンテストのRated成績を集計します。同点の場合は同順位です。</p>
   <p>{legacyGrowth?'このリーグの成績は、リーグ内のレート順位を使う旧ルールで確定しています。':descriptions[method]}</p>
   {needsBaseline(method)&&<p>開始時レートはリーグ開始までに終了した最後のRated成績から取得します。開始時にレートのない人は順位対象外です。</p>}
   {method==='finalRating'&&<p>順位に必要な参加回数は対象コンテストで数えます。レートはAtCoderアルゴリズム部門の全Ratedコンテストを反映します。</p>}
   {method==='growth'&&!legacyGrowth&&<p><a href="https://atcoder.jp/users/tourist?graph=dist">AtCoder公式のレート分布</a>（2026年12月15日取得）を開始時と現在・終了時の両方に使います。上位％はレート帯の人数からの推定値です。レートには対象種別以外も含め、終了時点までの変動を使います。</p>}
   {method==='handicap'&&<p>期待勝率は 1 ÷ (1 + 10^((相手の開始時レート − 自分の開始時レート) / 400)) です。参加中の対戦相手がいない回は0点です。</p>}
 </>
 return <><h1>{l.name}</h1><p className="description">{l.description}</p><p>主催者 <a href={'https://atcoder.jp'+userPath(detail.owner)}>{detail.owner}</a> ／ {states[state]} ／ {visibility[l.visibility]} ／ 参加人数 {detail.participants}/{l.max_members}</p><p>{jst(l.start_at)} ～ {jst(l.end_at)}（JST）</p>
 <p>集計方式　<strong>{methods[method]}</strong></p>
 {!data?rules:tab!=='rules'&&<p>対象 {l.types.join('・')} ／ 最低参加回数 {l.min_contest_count}回 ／ レート条件 {l.min_rating??'下限なし'} ～ {l.max_rating??'上限なし'}</p>}
 {data&&<p>成績の最終更新 {data.last_sync?jst(data.last_sync)+'（JST）':'未同期'}</p>}
 {q.message&&<p className="notice" role="status">{q.message}</p>}
 {open&&detail.membership!=='active'&&detail.membership!=='removed'&&(me?<form action={leagueAction} className="fields">{hidden('join')}{l.visibility==='private'&&!detail.is_owner&&<label>参加パスワード<input name="password" type="password" required maxLength={72}/></label>}<button className="primary">参加する</button></form>:<div className="fields">
   <Link className="button primary" href={accountPath(destination)}>ログインして参加手続きへ</Link>
 </div>)}
 {state==='running'&&detail.membership==='active'&&<details><summary>途中棄権する</summary>
   <p>棄権すると順位の集計対象から外れます。</p>
   <form action={leagueAction}>{hidden('withdraw')}<button>棄権を確定する</button></form>
 </details>}
 {!data?<p>順位表・成績・履歴は参加後に閲覧できます。</p>:<>
 <div className="tabs">{Object.entries(tabs).map(([key,label])=><Link key={key} prefetch={key==='compare'?false:undefined} aria-current={tab===key?'page':undefined} href={'?tab='+key+(invite?'&invite='+invite:'')}>{label}</Link>)}</div>
 {legacyGrowth&&tab==='ranking'&&<p>確定順位と成長倍率は旧ルール（リーグ内のレート順位）で集計されています。</p>}
 {tab==='ranking'&&(!rows.length?<p>参加者はまだいません。</p>:<div className="scroll"><table><thead><tr><th>順位</th><th>AtCoderユーザー</th><th>{methods[method]}</th>{needsBaseline(method)&&<th>{method==='growth'?'AtCoderレート（開始 → 現在・終了）':'開始時レート'}</th>}<th>参加回数 / 必要回数</th><th>参加状態</th>{data.contests.map(c=><th key={c.contest_slug}><a title={c.contest_name} href={'https://atcoder.jp/contests/'+c.contest_slug}>{c.contest_slug.toUpperCase()}</a></th>)}</tr></thead><tbody>{rows.map(r=>{
 const archived=final.get(r.user_id)
 const rank=archived?archived.final_rank:r.rank
 const score=archived?.score??r.score
 const status=r.status!=='active'?memberStates[r.status]:method==='finalRating'&&r.endRating==null
   ?r.endRating===undefined?'レート未同期':'レートなし':needsBaseline(method)&&r.start_rating==null
   ?r.start_rating===undefined?'レート未同期':'開始時レートなし':rank?'参加中':'参加回数不足'
 return <tr key={r.user_id}><td>{rank??'—'}</td><td>{profileLink(r.username,r.rating)}</td>
 <td style={{color:method==='average'||method==='top5'||method==='finalRating'?color(score):undefined}}>{formatScore(method,score)}</td>
 {needsBaseline(method)&&<td>{r.start_rating??'—'}{method==='growth'&&<> → {r.endRating??'—'}</>}</td>}
 <td>{archived?.contest_count??r.count}/{l.min_contest_count}</td><td>{status}</td>{data.contests.map(c=>{const score=r.scores.get(c.contest_slug)?.performance??null;return <td key={c.contest_slug} style={{color:color(score)}}>{score??'—'}</td>})}</tr>
 })}</tbody></table></div>)}
 {tab==='compare'&&<Comparison detail={detail}/>}
 {legacyGrowth&&tab==='trend'&&<p>順位推移は現在の AtCoder レート分布を使った試算です。</p>}
 {tab==='trend'&&<ChartLoader method={method} members={data.members} performances={data.performances} contests={data.contests} history={data.history} minimum={l.min_contest_count}/>}
 {tab==='scores'&&(!data.performances.length?<p>成績はまだありません。</p>:<div className="scroll"><table><thead><tr><th>ユーザー</th><th>コンテスト</th><th>パフォーマンス</th><th>コンテスト内順位</th><th>レート変動</th><th>開催開始（JST）</th></tr></thead><tbody>{data.performances.map(p=>{const m=members.get(p.user_id)!,c=contests.get(p.contest_slug)!;return <tr key={p.user_id+p.contest_slug}><td>{profileLink(m.username,m.rating)}</td><td><a href={'https://atcoder.jp/contests/'+c.contest_slug}>{c.contest_name}</a></td><td style={{color:color(p.performance)}}>{p.performance}</td><td>{p.contest_rank}</td><td>{p.old_rating} → {p.new_rating}</td><td>{jst(c.start_at)}</td></tr>})}</tbody></table></div>)}
 {tab==='rules'&&<><h2>競技ルール</h2>{rules}</>}
 {tab==='history'&&(!data.history.length?<p>履歴はありません。</p>:<div className="scroll"><table><thead><tr><th>日時（JST）</th><th>操作</th><th>対象</th><th>実行者</th><th>理由</th></tr></thead><tbody>{data.history.map(e=><tr key={e.id}><td>{jst(e.created_at)}</td><td>{{withdraw:'途中棄権',remove:'除名',rejoin:'再加入',add:'代理追加'}[e.action]}</td><td>{e.target}</td><td>{e.actor}</td><td>{e.reason??'—'}</td></tr>)}</tbody></table></div>)}
 {tab==='manage'&&<><h2>リーグ管理</h2>{state!=='finished'&&<form action={leagueAction}>{hidden('sync')}<SyncButton/></form>}{state==='upcoming'&&<><LeagueForm league={l}/><details><summary>リーグを削除</summary><form action={leagueAction}>{hidden('delete')}<p>リーグと参加記録を削除します。この操作は取り消せません。</p><button>削除を実行</button></form></details></>}
 {state!=='upcoming'&&<form action={leagueAction} className="fields">{hidden('capacity')}
   <label>定員（1〜100人）<input name="capacity" type="number" required min={Math.max(1,detail.participants)} max={100} defaultValue={l.max_members}/></label>
   <button>定員を変更</button>
 </form>}
 {open&&l.visibility!=='public'&&<><form action={leagueAction}>{hidden('invite')}<button>招待リンクを発行・再発行</button></form>{inviteCode&&<p><input readOnly aria-label="招待リンク" size={60} value={new URL('/league/'+id+'?invite='+inviteCode,appOrigin()).href}/></p>}</>}
 {open&&<><h2>競技者を代理追加</h2><form action={leagueAction} className="fields">{hidden('add')}<label>AtCoder ID<input name="username" autoComplete="off" required/></label><button>競技者を追加</button></form>
 <h2>参加者を除名</h2>{data.members.filter(m=>m.status!=='removed').map(m=><form className="fields" action={leagueAction} key={m.user_id}>{hidden('remove')}<input type="hidden" name="target" value={m.user_id}/><label>{m.username} の除名理由<input name="reason" required maxLength={1000}/></label><button>除名する</button></form>)}</>}
 {!open&&<p>操作できる項目はありません。</p>}</>}
 </>}</>
}
