'use server'
import {accountPath,leagueDestination} from '../lib/account'
import { randomBytes, createHash } from 'node:crypto'
import { redirect } from 'next/navigation'
import { cookies } from 'next/headers'
import { auth, checked, db, user } from '../lib/db'
import { profile } from '../lib/profile'
import type { Detail } from '../lib/model'
import { atcoder, history, pause, userPath, validUsername } from '../supabase/functions/_shared/atcoder'

const val = (data:FormData,key:string) => String(data.get(key)??'')
const hex = (value:string) => createHash('sha256').update(value).digest('hex')
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const tokenShape = /^[A-Za-z0-9_-]{43}$/
const origin = () => new URL(process.env.NEXT_PUBLIC_APP_URL!).origin
const message = (path:string, msg:string) => redirect(path+(path.includes('?')?'&':'?')+'message='+encodeURIComponent(msg))

export async function accountAction(form:FormData) {
  const supabase = await auth()
  const mode = val(form,'mode'), email=val(form,'email'), password=val(form,'password')
  const next=leagueDestination(val(form,'next'))
  const login=accountPath(next)
  switch(mode) {
    case 'signup':
    case 'reset': {
      const signup=mode==='signup'
      const path=accountPath(next,mode)
      if (signup && password.length<8) message(path,'パスワードは8文字以上にしてください')
      const {error}=signup
        ? await supabase.auth.signUp({email,password,options:{emailRedirectTo:origin()+'/auth/callback'}})
        : await supabase.auth.resetPasswordForEmail(email,{redirectTo:origin()+'/auth/callback?recovery=1'})
      if (error?.status===429 || error?.code==='over_email_send_rate_limit') {
        message(path,'メール送信の上限に達しました。受信箱と迷惑メールを確認し、届いていない場合は時間をおいてお試しください。')
      }
      if (error) message(path,signup?'登録できませんでした。入力内容を確認して、もう一度お試しください。':'再設定メールを送信できませんでした。時間をおいてお試しください。')
      if (signup) {
        const jar=await cookies()
        jar.set('atl-after-signup',next,{path:'/auth/callback',httpOnly:true,sameSite:'lax',
          secure:process.env.NODE_ENV==='production',maxAge:next?3600:0})
      }
      redirect(accountPath(next,signup?'confirm':'reset-sent'))
      break
    }
    case 'password':
      if (!(await user()) || password.length<8 || (await supabase.auth.updateUser({password})).error)
        message('/account?recovery=1','パスワードを更新できませんでした')
      message('/account','パスワードを更新しました')
      break
    case 'logout':
      await supabase.auth.signOut()
      redirect('/')
    case 'login': {
      const {error}=await supabase.auth.signInWithPassword({email,password})
      if (error?.code==='email_not_confirmed') message(login,'確認メールのリンクを開いて登録を完了してください。')
      if (error) message(login,'ログインできませんでした。メールアドレスとパスワードを確認してください。')
      redirect(login)
    }
    default: message('/account','操作を確認してください')
  }
}

export async function issue(form:FormData) {
  const next=leagueDestination(val(form,'next'))
  const path=accountPath(next)
  const me=await user()
  if (!me) redirect(path)
  const username=val(form,'username').trim()
  if (!validUsername(username)) message(path,'AtCoder IDをご確認ください')
  const code='AtLeague-'+randomBytes(24).toString('base64url')
  const result=await db().rpc('issue_verification',{uid:me.id,username,code})
  if (result.error) message(path,'認証コードを発行できませんでした。時間をおいてお試しください')
  if (!result.data) message(path,'前回の発行から1分以上空けてお試しください')
  ;(await cookies()).set('atl-proof',code,{httpOnly:true,secure:process.env.NODE_ENV==='production',sameSite:'lax',path:'/account',maxAge:1800})
  redirect(path)
}

export async function verify(form:FormData) {
  const next=leagueDestination(val(form,'next'))
  const path=accountPath(next)
  const me=await user()
  if (!me) redirect(path)
  const jar=await cookies()
  const code=jar.get('atl-proof')?.value
  if (!code) message(path,'認証コードを発行してください')
  const result=await db().rpc('claim_verification',{uid:me.id})
  const pending=result.data?.[0]
  if (result.error) message(path,'本人確認を開始できませんでした。時間をおいてお試しください')
  if (!pending || pending.token_hash!==hex(code!)) message(path,'コードの期限と前回の確認時刻をご確認ください')
  const info=await profile(pending.atcoder_username).catch(()=>null)
  if (!info) message(path,'AtCoderのプロフィールを取得できませんでした。IDを確認し、時間をおいてお試しください')
  if (!info!.affiliation.split(/\s+/).includes(code!)) message(path,'所属欄で認証コードを確認できませんでした')
  const linked=await db().rpc('complete_verification',{uid:me.id,token_id:pending.id,proof_hash:hex(code!),username:info!.username,rating:info!.rating})
  if (linked.error?.message==='already_linked') message(path,'このAtCoder IDはすでに連携されています')
  if (linked.error) {
    const {code: errorCode, message: detail}=linked.error
    console.error('complete_verification failed', {code:errorCode})
    if (errorCode==='23514' && detail.includes('profiles_atcoder_username_check')) {
      message(path,'現在のデータベース設定ではこのAtCoder IDを保存できません（23514）')
    }
    if (errorCode==='23505' && detail.includes('profiles_auth_user_id_key')) {
      message(path,'このアカウントにはAtCoder IDがすでに連携されています')
    }
    const reference=/^[A-Z0-9]{5,8}$/.test(errorCode)?'（'+errorCode+'）':''
    message(path,'連携を保存できませんでした'+reference)
  }
  if (!linked.data) message(path,'認証コードの有効期限をご確認ください')
  jar.set('atl-proof','',{path:'/account',maxAge:0})
  if (next) redirect(next)
  message(path,'AtCoderアカウントを連携しました')
}

async function cacheParticipantPerformances(client:ReturnType<typeof db>, leagueId:string, username:string) {
  // ILIKE resolves case differences with older profiles. Escape its wildcard characters.
  const exactName=username.replace(/[\\%_]/g,'\\$&')
  const [league, participant, raw] = await Promise.all([
    client.from('leagues').select('start_at,end_at,types').eq('id',leagueId).single(),
    client.from('profiles').select('id,atcoder_username').ilike('atcoder_username',exactName).single(),
    atcoder(userPath(username)+'/history/json'),
  ])
  const window=checked(league)
  const profile=checked(participant)
  if (!window || !profile || profile.atcoder_username.toLowerCase()!==username.toLowerCase()) {
    throw Error('League or participant unavailable')
  }
  const {start_at,end_at,types}=window
  const start=Date.parse(start_at)
  const results=history(JSON.parse(raw)).filter(row=>row.is_rated && Date.parse(row.end_at)>start)
  for (let offset=0;offset<results.length;offset+=100) {
    const batch=results.slice(offset,offset+100)
    const contests=checked(await client.from('contests').select('contest_slug')
      .in('contest_slug',batch.map(row=>row.contest_slug)).in('contest_type',types)
      .gte('start_at',start_at).lt('start_at',end_at)) ?? []
    const eligible=new Set(contests.map(contest=>contest.contest_slug))
    const rows=batch.filter(row=>eligible.has(row.contest_slug)).map(row=>({
      user_id:profile.id,contest_slug:row.contest_slug,performance:row.performance,contest_rank:row.contest_rank,
      old_rating:row.old_rating,new_rating:row.new_rating,is_rated:row.is_rated,
    }))
    // The regular sync may already have fresher data for these contests.
    if (rows.length) checked(await client.from('performances').upsert(rows,{
      onConflict:'user_id,contest_slug',ignoreDuplicates:true,
    }))
  }
}

async function syncLeaguePerformances(client:ReturnType<typeof db>, ownerId:string, leagueId:string) {
  const path='/league/'+leagueId+'?tab=manage'
  const detail=checked(await client.rpc('league_detail',{uid:ownerId,lid:leagueId,token:null})) as Detail|null
  if (!detail?.is_owner || detail.state==='finished' || !detail.data) {
    return message(path,'このリーグの成績を同期できません')
  }
  const participants=detail.data.members.filter(member=>member.status==='active')
  if (!participants.length) return message(path,'同期する参加者がいません')
  if (!checked(await client.rpc('reserve_join',{uid:ownerId}))) return message(path,'少し待ってから同期をお試しください')

  const contests=new Set(detail.data.contests.map(contest=>contest.contest_slug))
  let completed=0
  for (let offset=0;offset<participants.length;offset+=4) {
    if (offset>0) await pause(500)
    const results=await Promise.allSettled(participants.slice(offset,offset+4).map(async participant=>{
      const observed=new Date().toISOString()
      const raw=await atcoder(userPath(participant.username)+'/history/json')
      const entries=history(JSON.parse(raw)).filter(row=>row.is_rated && contests.has(row.contest_slug))
      if (entries.length) checked(await client.rpc('cache_performances',{uid:participant.user_id,entries,observed}))
    }))
    completed+=results.filter(result=>result.status==='fulfilled').length
    // Stop making requests when AtCoder asks us to slow down.
    if (results.some(result=>result.status==='rejected' && String(result.reason).includes('AtCoder HTTP 429'))) break
  }
  message(path,completed===participants.length
    ? `${completed}人の成績を同期しました`
    : `${participants.length}人中${completed}人の成績を同期しました。残りは時間をおいてお試しください`)
}

export async function leagueAction(form:FormData) {
  const me=await user()
  if (!me) redirect('/account')
  const op=val(form,'op'), lid=val(form,'id'), supplied=val(form,'invite')
  if (op!=='create'&&!uuid.test(lid)) redirect('/leagues')
  if (op==='sync') return syncLeaguePerformances(db(),me.id,lid)
  const params=new URLSearchParams()
  if (['edit','add','remove','invite','delete'].includes(op)) params.set('tab','manage')
  if (tokenShape.test(supplied)) params.set('invite',supplied)
  const path=op==='create'?'/leagues/new':'/league/'+lid+(params.size?'?'+params:'')
  const token=op==='invite'?randomBytes(32).toString('base64url'):tokenShape.test(supplied)?supplied:null
  const payload={
    name:val(form,'name'),description:val(form,'description'),visibility:val(form,'visibility'),
    start:val(form,'start')+'+09:00',end:val(form,'end')+'+09:00',
    minRating:val(form,'minRating')||null,maxRating:val(form,'maxRating')||null,minimum:val(form,'minimum'),capacity:val(form,'capacity'),
    types:form.getAll('types'),password:val(form,'password'),token,target:val(form,'target'),reason:val(form,'reason')
  }
  if (op==='create'||op==='edit') {
    const start=Date.parse(payload.start), end=Date.parse(payload.end)
    if (!Number.isFinite(start) || !Number.isFinite(end)) message(path,'開始日時と終了日時を入力してください（日本時間）')
    if (end<=start) message(path,'終了日時は開始日時より後にしてください')
    if (payload.name.trim()==='') message(path,'リーグ名を入力してください')
    if (payload.types.length===0) message(path,'対象コンテストを1つ以上選んでください')
    if (payload.minRating!==null && payload.maxRating!==null && Number(payload.minRating)>Number(payload.maxRating)) {
      message(path,'レート上限はレート下限以上にしてください')
    }
  }
  const client=db()
  let entry: {username:string;rating:number|null}|null=null
  if (op==='join'||op==='add') {
    if (op==='add') {
      const {data:detail}=await client.rpc('league_detail',{uid:me.id,lid,token:null})
      if (!detail?.is_owner || !['running','upcoming'].includes(detail.state)) message(path,'主催者のみ競技者を追加できます')
    }
    const {data:p}=await client.from('profiles').select('atcoder_username').eq('auth_user_id',me.id).maybeSingle()
    if (!p) redirect(accountPath(path))
    if (!(await client.rpc('reserve_join',{uid:me.id})).data) message(path,'少し待ってから参加をお試しください')
    const username=op==='add'?val(form,'username').trim():p!.atcoder_username
    const info=await profile(username).catch(()=>null)
    if (!info) message(path,'加入時のAtCoderレートを確認できませんでした')
    entry={username:info!.username,rating:info!.rating}
  }
  const result=await client.rpc('manage_league',{uid:me.id,lid:lid||null,operation:op,payload:{...payload,...entry}})
  if (result.error) {
    const errors:Record<string,string>={verification_required:'先にAtCoderの本人確認を行ってください',capacity:'定員の条件を満たしていません',league_limit:'作成上限に達しています',rating:'レート条件を満たしていません',removed:'除名済みのため参加できません',invalid_invite:'招待リンクが無効です',invalid_password:'参加パスワードをご確認ください',league_locked:'現在の開催状態では操作できません'}
    if (result.error.message==='invalid_start') message(path,'サーバーが過去の開始日時に未対応です')
    const explanation=errors[result.error.message]
    if (explanation) message(path,explanation)
    const {code}=result.error
    console.error('manage_league failed',{operation:op,code})
    const reference=/^[A-Z0-9]{5,8}$/.test(code)?'（'+code+'）':''
    message(path,(op==='create'?'リーグを作成できませんでした':'操作できませんでした')+reference)
  }
  if (entry) {
    await cacheParticipantPerformances(client,lid,entry.username).catch(error=>{
      console.error('Could not load participant performances',error)
    })
  }
  if (op==='delete') redirect('/leagues')
  if (op==='invite') {
    ;(await cookies()).set('atl-invite',token!,{httpOnly:true,secure:process.env.NODE_ENV==='production',sameSite:'lax',path:'/league/'+lid,maxAge:300})
    redirect('/league/'+lid+'?tab=manage')
  }
  redirect('/league/'+result.data+(op==='remove'||op==='edit'||op==='add'?'?tab=manage':''))
}
