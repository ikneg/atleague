import { NextRequest, NextResponse } from 'next/server'
import {createServerClient} from '@supabase/ssr'
export async function middleware(request:NextRequest) {
  let response=NextResponse.next({request})
  if (!request.cookies.getAll().some(c=>c.name.startsWith('sb-'))) return response
  const client=createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!,process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,{
    cookies:{getAll:()=>request.cookies.getAll(),setAll:values=>{
      for (const {name,value} of values) request.cookies.set(name,value)
      response=NextResponse.next({request})
      for (const {name,value,options} of values) response.cookies.set(name,value,options)
    }}
  })
  await client.auth.getUser()
  return response
}
export const config={matcher:['/((?!_next/static|_next/image|favicon.ico|auth/callback).*)']}
