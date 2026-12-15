import {expect,it,vi} from 'vitest'
import React from 'react'
import {renderToStaticMarkup} from 'react-dom/server'
import LeaguePage from '../app/league/[id]/page'

const mock=vi.hoisted(()=>({name:'',loggedIn:true,verified:true}))
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>undefined})}))
vi.mock('../app/actions',()=>({leagueAction:async()=>{}}))
vi.mock('../app/league/[id]/comparison',()=>({default:()=> 'ADMIN_COMPARISON'}))
vi.mock('../lib/db',()=>({
  user:async()=>mock.loggedIn?{id:'auth-id'}:null,
  checked: (v:unknown)=>v,
  db:()=>({
    rpc:async()=>({league:{types:['ABC'],start_at:'2026-01-01',end_at:'2026-03-01'},state:'finished',owner:'example',
      data:{members:[],contests:[],performances:[],history:[]}}),
    from:()=>({select:()=>({eq:(key:string,id:string)=>{
      expect([key,id]).toEqual(['auth_user_id','auth-id'])
      return {maybeSingle:async()=>({atcoder_username:mock.name,atcoder_verified_at:mock.verified?'2025-10-10':null})}
    }})})
  })
}))
it('比較URLの直接アクセスでも本人確認済みの対象者にだけタブと比較表を返す',async()=>{
  vi.stubGlobal('React',React)
  try {
    const render=async()=>renderToStaticMarkup(await LeaguePage({
      params:Promise.resolve({id:'11111111-1111-4111-8111-111111111111'}),searchParams:Promise.resolve({tab:'compare'})
    }))
    for(const [name,loggedIn,verified,allowed] of [
      ['genki_js',false,true,false],['other',true,true,false],['genki_js',true,false,false],['genki_js',true,true,true]
    ] as const){
      Object.assign(mock,{name,loggedIn,verified})
      const html=await render()
      expect(html.includes('集計比較')).toBe(allowed)
      expect(html.includes('ADMIN_COMPARISON')).toBe(allowed)
    }
  } finally {
    vi.unstubAllGlobals()
  }
})
