'use client'

import {useEffect,useState} from 'react'
import {useFormStatus} from 'react-dom'

export default function SubmitButton({label,wait=0}: {label:string;wait?:number}) {
  const {pending}=useFormStatus()
  const [seconds,setSeconds]=useState(wait)
  useEffect(()=>{
    setSeconds(wait)
    if (!wait) return
    const until=Date.now()+wait*1000
    const timer=setInterval(()=>{
      const left=Math.max(0,Math.ceil((until-Date.now())/1000))
      setSeconds(left)
      if (!left) clearInterval(timer)
    },1000)
    return ()=>clearInterval(timer)
  },[wait])
  return <button className="primary" disabled={pending||seconds>0}>
    {pending?'処理中…':seconds>0?`あと${seconds}秒で再確認できます`:label}
  </button>
}
