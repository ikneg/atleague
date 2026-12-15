'use client'

import { useFormStatus } from 'react-dom'

export default function SyncButton() {
  const { pending } = useFormStatus()
  return <button disabled={pending}>{pending ? '同期中…' : '全員の成績を同期'}</button>
}
