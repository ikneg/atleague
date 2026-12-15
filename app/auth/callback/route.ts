import { NextRequest, NextResponse } from 'next/server'
import { auth } from '../../../lib/db'

export async function GET(request:NextRequest) {
  const url=new URL('/account',process.env.NEXT_PUBLIC_APP_URL!)
  const code=request.nextUrl.searchParams.get('code')
  if (!code || (await (await auth()).auth.exchangeCodeForSession(code)).error) url.searchParams.set('message','認証リンクを確認できませんでした')
  else if (request.nextUrl.searchParams.get('recovery')==='1') url.searchParams.set('recovery','1')
  return NextResponse.redirect(url)
}
