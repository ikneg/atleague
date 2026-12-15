import {describe,it,expect} from 'vitest'
import {atcoderTopPercent} from '../lib/atcoder-percentile'
import {withRatings} from '../lib/comparison'
import {rankings,type Member,type Contest,type Performance} from '../lib/model'
import {methodKeys,type Method} from '../lib/scoring'
import {ratingTimeline} from '../supabase/functions/_shared/ratings'
import {history} from '../supabase/functions/_shared/atcoder'
import fixture from './fixtures/history.json'

const member=(name:string,rating:number|null,end:number):Member=>({
  user_id:name,username:name,status:'active',rating:end,rating_at_join:999,joined_at:'2026-03-01',
  withdrawn_at:null,removed_at:null,start_rating:rating,changes:[{at:'2026-02-01',rating:end}]
})
const contests:Contest[]=Array.from({length:13},(_,i)=>({contest_slug:'abc'+i,contest_type:'ABC',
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
  it('成長倍率はAtCoder全体のレート分布を使い、リーグの参加者構成には依存しない',()=>{
    const growth=results('growth')
    expect(growth[0].score).toBeCloseTo(11243/5986,8)
    expect(growth[1].score).toBeCloseTo(4906/7337,8)
    expect(rankings([members[0]],scores,contests,1,'growth')[0].score).toBe(growth[0].score)
    expect(atcoderTopPercent(1250)).toBeCloseTo(100*(11243-2224/2)/125246,10)
    expect(atcoderTopPercent(4000)).toBeCloseTo(100*4/125246,10)
    expect(results('difference').map(r=>r.score)).toEqual([100,-100])
  })
  it('終了時レートで順位を付け、開始時に未レートでも終了時レートを使う',()=>{
    const firstRated=member('a',null,1500)
    expect(rankings([firstRated,members[1]],scores,contests,1,'finalRating').map(r=>r.score)).toEqual([1500,1400])
    expect(rankings([{...firstRated,changes:[]}],scores,contests,1,'finalRating')[0].rank).toBeNull()
  })
  it('指数化Perfは高い方から12回の和を取り、参加回数は全対象回を数える',()=>{
    const entries=[0,...Array<number>(11).fill(400),800].map((p,i)=>perf('a',p,i))
    expect(rankings(members,entries,contests,13,'exponentialTop12')[0]).toMatchObject({score:26000,count:13,rank:1})
    expect(rankings(members,[perf('a',800)],contests,1,'exponentialTop12')[0].score).toBe(4000)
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
})
