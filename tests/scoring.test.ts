import {describe,it,expect} from 'vitest'
import {canCompare,withRatings} from '../lib/comparison'
import {rankings,type Member,type Contest,type Performance} from '../lib/model'
import {methodKeys,type Method} from '../lib/scoring'
import {ratingTimeline} from '../supabase/functions/_shared/ratings'
import {history} from '../supabase/functions/_shared/atcoder'
import fixture from './fixtures/history.json'

const member=(name:string,rating:number|null,end:number):Member=>({
  user_id:name,username:name,status:'active',rating:end,rating_at_join:999,joined_at:'2026-03-01',
  withdrawn_at:null,removed_at:null,start_rating:rating,changes:[{at:'2026-02-01',rating:end}]
})
const contests:Contest[]=Array.from({length:6},(_,i)=>({contest_slug:'abc'+i,contest_type:'ABC',
  contest_name:'ABC',start_at:'2026-01-01',end_at:'2026-02-01'}))
const perf=(id:string,score:number,i=0,rank=1):Performance=>({user_id:id,performance:score,
  contest_slug:'abc'+i,is_rated:true,contest_rank:rank,old_rating:1000,new_rating:1000})
const members=[member('a',1200,1500),member('b',1600,1400)]
const scores=[perf('a',1300),perf('b',1500,0,2),{...perf('b',3000,1),is_rated:false}]
const results=(method:Method)=>rankings(members,scores,contests,1,method)
describe('方式別の集計',()=>{
  it('上位5回は参加回数を保ち、指数化は各回の換算後に平均する',()=>{
    const entries=[0,1200,1200,1200,1200,1200].map((s,i)=>perf('a',s,i))
    expect(rankings(members,entries,contests,6,'top5')[0]).toMatchObject({score:1200,count:6,rank:1})
    expect(rankings(members,[perf('a',1200),perf('a',1600,1)],contests,1,'exponential')[0].score).toBe(150)
  })
  it('リーグ内上位100%から50%で2倍、逆は0.5倍',()=>{
    expect(results('growth').map(r=>r.score)).toEqual([2,0.5])
    expect(results('difference').map(r=>r.score)).toEqual([100,-100])
  })
  it('対戦はコンテスト順位を使用し、格下の勝利を大きく評価する',()=>{
    expect(results('points').map(r=>r.score)).toEqual([2,1])
    expect(results('handicap')[0].score).toBeCloseTo(10/11)
    expect(results('handicap')[1].score).toBeCloseTo(-10/11)
    expect(rankings(members,[perf('a',500),perf('b',500)],contests,1,'points').map(r=>r.rank)).toEqual([1,1])
  })
  it('指数ペナルティは小さい順に並べ、合計を使う',()=>{
    expect(results('penalty').map(r=>r.score)).toEqual([0.05,20])
    expect(rankings(members,[...scores,perf('a',1200,1)],contests,1,'penalty')[0].score).toBe(1.05)
  })
  it('開始時のレートなしを0として扱わず、全方式でUnratedと参加不足を除外する',()=>{
    for(const m of ['growth','handicap','difference','penalty'] as const){
      expect(rankings([member('a',null,123)],scores,contests,1,m)[0].rank).toBeNull()
    }
    for(const m of methodKeys) expect(rankings(members,scores,contests,2,m).every(r=>r.count===1&&r.rank===null)).toBe(true)
  })
  it('期間外のレート変更は成長に含めない',()=>{
    const timeline=ratingTimeline(history(fixture))
    expect(timeline).toHaveLength(1)
    const first=timeline[0].at
    expect(withRatings(members[0],[...timeline,{at:'2027-01-01',rating:5000}],first,'2026-01-01'))
      .toMatchObject({start_rating:1130,changes:[]})
  })
  it('本人確認済みのgenki_jsだけが比較できる',()=>{
    expect(canCompare(null)).toBe(false)
    expect(canCompare({atcoder_username:'genki_js',atcoder_verified_at:null})).toBe(false)
    expect(canCompare({atcoder_username:'genkiXjs',atcoder_verified_at:'2026-01-01'})).toBe(false)
    expect(canCompare({atcoder_username:'genki_js',atcoder_verified_at:'2026-01-01'})).toBe(true)
  })
})
