import {leagueDestination} from '../../../lib/account'
import { NextRequest, NextResponse } from 'next/server'
import { auth } from '../../../lib/db'

export async function GET(request:NextRequest) {
  const url=new URL('/account',process.env.NEXT_PUBLIC_APP_URL!)
  const code=request.nextUrl.searchParams.get('code')
  if (!code || (await (await auth()).auth.exchangeCodeForSession(code)).error) url.searchParams.set('message','認証リンクを確認できませんでした')
  else if (request.nextUrl.searchParams.get('recovery')==='1') url.searchParams.set('recovery','1')
  else {
    const next=leagueDestination(request.cookies.get('atl-after-signup')?.value)
    if (next) url.searchParams.set('next',next)
  }
  const response=NextResponse.redirect(url)
  if (request.cookies.has('atl-after-signup')) {
    response.cookies.set('atl-after-signup','',{path:'/auth/callback',maxAge:0})
  }
  return response
}
