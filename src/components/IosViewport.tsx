'use client'
import { useEffect } from 'react'
import { isIosDevice, keepIosViewport } from '@/lib/iosViewport'

// Только после гидрации: изменённый раньше meta React не узнал бы и добавил бы второй.
export default function IosViewport() {
  useEffect(() => {
    if (isIosDevice(navigator.userAgent, navigator.maxTouchPoints)) return keepIosViewport(document)
  }, [])
  return null
}
