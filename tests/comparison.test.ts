import {expect,it,vi} from 'vitest'
import React from 'react'
import {renderToStaticMarkup} from 'react-dom/server'
import LeaguePage from '../app/league/[id]/page'

const mock=vi.hoisted(()=>({loggedIn:true,hasData:true}))
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>undefined})}))
vi.mock('../app/actions',()=>({leagueAction:async()=>{}}))
vi.mock('../app/league/[id]/comparison',()=>({default:()=> 'COMPARISON_TABLE'}))
vi.mock('../lib/db',()=>({
  user:async()=>mock.loggedIn?{id:'auth-id'}:null,
  checked: (v:unknown)=>v,
  db:()=>({
    rpc:async()=>({league:{types:['ABC'],start_at:'2026-01-01',end_at:'2026-03-01'},state:'finished',owner:'example',
      data:mock.hasData?{members:[],contests:[],performances:[],history:[]}:null})
  })
}))
it('成績を閲覧できる場合はログインの有無にかかわらず比較表を返す',async()=>{
  vi.stubGlobal('React',React)
  try {
    const render=async()=>renderToStaticMarkup(await LeaguePage({
      params:Promise.resolve({id:'11111111-1111-4111-8111-111111111111'}),searchParams:Promise.resolve({tab:'compare'})
    }))
    for(const loggedIn of [false,true]){
      mock.loggedIn=loggedIn
      for(const hasData of [false,true]){
        mock.hasData=hasData
        const html=await render()
        expect(html.includes('集計比較')).toBe(hasData)
        expect(html.includes('COMPARISON_TABLE')).toBe(hasData)
      }
    }
  } finally {
    vi.unstubAllGlobals()
  }
})
