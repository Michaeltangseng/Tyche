import { describe, expect, it } from 'vitest'
import { displayChatTitle } from '../../chat-title.js'
import { setLocale } from '../../i18n.js'

describe('default chat titles', () => {
  it('shows the placeholder in the active language', () => {
    setLocale('en')
    expect(displayChatTitle('新聊天')).toBe('New chat')
    expect(displayChatTitle('新聊天 2')).toBe('New chat 2')
    expect(displayChatTitle('搭建苹果 iPhone')).toBe('搭建苹果 iPhone')

    setLocale('zh')
    expect(displayChatTitle('New chat')).toBe('新聊天')
    expect(displayChatTitle('New chat 3')).toBe('新聊天 3')
    setLocale('en')
  })
})
