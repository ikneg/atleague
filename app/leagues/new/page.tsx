import {redirect} from 'next/navigation'
import {checked,db,user} from '../../../lib/db'
import {LeagueForm} from '../../components'
export default async function NewLeague({searchParams}:{searchParams:Promise<{message?:string}>}) {
  const me=await user()
  if (!me) redirect('/account')
  if (!checked(await db().from('profiles').select('id').eq('auth_user_id',me.id).maybeSingle())) redirect('/account')
  const {message}=await searchParams
  return <><h1>リーグ作成</h1>{message&&<p role="status" className="notice">{message}</p>}<LeagueForm/></>
}
