import en from './locales/en.js'
import zh from './locales/zh.js'
import { t as translate } from './i18n.js'

const DEFAULT_BASES = [en['room.newChatTitle'], zh['room.newChatTitle']].filter(Boolean)

export function defaultChatTitleSuffix(title) {
  const value = String(title || '').trim()
  for (const base of DEFAULT_BASES) {
    if (value === base) return ''
    const prefix = `${base} `
    const suffix = value.slice(prefix.length)
    if (value.startsWith(prefix) && /^\d+$/.test(suffix)) return suffix
  }
  return null
}

export function displayChatTitle(title, translateTitle = translate) {
  const suffix = defaultChatTitleSuffix(title)
  if (suffix === null) return String(title || '')
  const base = translateTitle('room.newChatTitle')
  return suffix ? `${base} ${suffix}` : base
}
