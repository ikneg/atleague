import {describe,expect,it} from 'vitest'
import {rankings,type Contest,type Member,type Performance} from '../lib/model'
const member=(id:string,status='active'):Member=>({user_id:id,username:id,status,rating:2100,rating_at_join:900,joined_at:'2026-04-01',withdrawn_at:null,removed_at:null})
const contest=(id:string):Contest=>({contest_slug:id,contest_type:'ABC',contest_name:id,start_at:'2026-03-01',end_at:'2026-03-01'})
const perf=(id:string,score:number,slug='abc1',rated=true):Performance=>({user_id:id,performance:score,contest_slug:slug,is_rated:rated,contest_rank:1,old_rating:900,new_rating:2100})
describe('順位',()=>{
 it('同順位と競技順位を使用する',()=>{
   const users=['a','b','c','d'].map(id=>member(id))
   expect(rankings(users,[perf('a',40),perf('b',30),perf('c',30),perf('d',20)],[contest('abc1')],1).map(r=>r.rank)).toEqual([1,2,2,4])
 })
 it('丸め前の平均と異なる分母での同順位を扱う',()=>{
   const rows=rankings(['a','b','c'].map(id=>member(id)),[perf('a',3),perf('b',2),perf('b',4,'abc2'),perf('c',2),perf('c',3,'abc2')],[contest('abc1'),contest('abc2')],1)
   expect(rows.map(r=>[r.average,r.rank])).toEqual([[3,1],[3,1],[2.5,3]])
 })
 it('最小参加回数、棄権、除名を適用し、途中加入前のRatedゼロ成績を保持する',()=>{
   const rows=rankings([member('a'),member('b'),member('c','withdrawn'),member('d','removed')],[perf('a',0),perf('a',100,'abc2',false),perf('a',300,'arc1'),perf('c',500),perf('d',600)],[contest('abc1'),contest('abc2')],2)
   expect(rows.find(r=>r.user_id==='a')).toMatchObject({count:1,average:0,rank:null})
   expect(rows.find(r=>r.user_id==='b')).toMatchObject({count:0,average:null,rank:null})
   expect(rows.every(r=>r.rank===null)).toBe(true)
   expect(rankings([member('c','withdrawn'),member('d','removed')],[perf('c',500),perf('d',600)],[contest('abc1')],1).every(r=>r.rank===null)).toBe(true)
 })
})
