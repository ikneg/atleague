'use client'

import {useFormStatus} from 'react-dom'

export default function SubmitButton({label}: {label:string}) {
  const {pending}=useFormStatus()
  return <button className="primary" disabled={pending}>{pending?'処理中…':label}</button>
}
