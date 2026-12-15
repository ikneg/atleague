import {methods,descriptions,methodKeys} from '../lib/scoring'
import Link from 'next/link'
import {leagueAction} from './actions'
import {jst,jstInput,states,types,visibility,type League,type LeagueRow} from '../lib/model'
export function LeagueTable({rows}: {rows:LeagueRow[]}) {
  if (!rows.length) return <p>該当するリーグはありません。</p>
  return <div className="scroll"><table><thead><tr><th>リーグ</th><th>集計方式</th><th>状態</th><th>開催期間（JST）</th><th>対象</th><th>参加人数 / 定員</th></tr></thead><tbody>{rows.map(row=><tr key={row.id}><td><Link href={'/league/'+row.id}>{row.name}</Link></td><td>{methods[row.scoring??'average']}</td><td>{states[row.state]}</td><td>{jst(row.start_at)} ～ {jst(row.end_at)}</td><td>{row.types.join('・')}</td><td>{row.participants}/{row.max_members}</td></tr>)}</tbody></table></div>
}
export function LeagueForm({league}: {league?:League}) {
  return <form action={leagueAction} className="stack">
    <input type="hidden" name="op" value={league?'edit':'create'}/><input type="hidden" name="id" value={league?.id??''}/>
    <label>リーグ名<input name="name" required maxLength={100} defaultValue={league?.name}/></label>
    <label>説明（任意）<textarea name="description" maxLength={5000} defaultValue={league?.description}/></label>
    <div className="fields"><label>開始日時（JST）<input name="start" type="datetime-local" required defaultValue={league&&jstInput(league.start_at)}/></label><label>終了日時（JST）<input name="end" type="datetime-local" required defaultValue={league&&jstInput(league.end_at)}/></label></div>
    <fieldset><legend>対象コンテスト（1つ以上）</legend>{types.map(type=><label key={type}><input type="checkbox" name="types" value={type} defaultChecked={league?league.types.includes(type):type==='ABC'}/> {type}</label>)}</fieldset>
    <fieldset className="scoring"><legend>集計方式</legend>
      {methodKeys.map(method=><label key={method}>
        <input type="radio" name="scoring" value={method} defaultChecked={(league?.scoring??'average')===method} required/>
        <span>{methods[method]}<small className="hint">{descriptions[method]}</small></span>
      </label>)}
    <p className="hint">成長倍率・ハンデ戦・開始時レートとの差・指数ペナルティは、リーグ開始時にレートがある人だけが順位対象です。</p>
    </fieldset>
    <div className="fields"><label>順位が付く最低参加回数<input name="minimum" type="number" required min={1} defaultValue={league?.min_contest_count??1}/></label><label>定員（1〜100人）<input name="capacity" type="number" required min={1} max={100} defaultValue={league?.max_members??20}/></label></div>
    <div className="fields"><label>レート下限<input type="number" placeholder="制限なし" name="minRating" min={0} defaultValue={league?.min_rating??undefined}/></label><label>レート上限<input type="number" placeholder="制限なし" name="maxRating" min={0} defaultValue={league?.max_rating??undefined}/></label></div>
    <label>公開範囲<select name="visibility" defaultValue={league?.visibility}>{Object.entries(visibility).map(([key,name])=><option key={key} value={key}>{name}</option>)}</select></label>
    <label>参加パスワード（非公開のみ、8〜72バイト）<input type="password" name="password" autoComplete="new-password" maxLength={72}/></label>
    <p className="hint">開始日時を過ぎるとリーグの設定変更と削除ができなくなります。</p>
    <button className="primary">{league?'保存':'リーグを作成'}</button>
  </form>
}
