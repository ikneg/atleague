import 'server-only'
import {verificationState} from './verification'
import { cache } from 'react'
import { createServerClient } from '@supabase/ssr'
import { createClient } from '@supabase/supabase-js'
import { cookies } from 'next/headers'

export async function auth() {
  const jar = await cookies()
  return createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!,process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,{
    cookies:{getAll:()=>jar.getAll(),setAll: values=>{try { for (const {name,value,options} of values) jar.set(name,value,options) } catch { /* read-only render */ }}}
  })
}
export function db() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!,process.env.SUPABASE_SERVICE_ROLE_KEY!,{auth:{persistSession:false}})
}
export const user = cache(async function user() {
  return (await (await auth()).auth.getUser()).data.user
})
export function checked<T>(result:{data:T;error:unknown}) {
  if (result.error) throw Error('データベースに接続できませんでした')
  return result.data
}

export async function pendingVerification(uid:string,code:string) {
  const token=checked(await db().from('verification_tokens')
    .select('atcoder_username,token_hash,expires_at,last_attempt_at')
    .eq('user_id',uid).is('consumed_at',null).maybeSingle())
  return verificationState(token,code)
}
