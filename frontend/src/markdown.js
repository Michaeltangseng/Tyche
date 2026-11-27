import DOMPurify from 'dompurify'
import { marked } from 'marked'

const FILE_EXTENSIONS = new Set(['md', 'txt', 'json', 'js', 'ts', 'vue', 'css', 'html', 'py', 'go', 'rs', 'yml', 'yaml', 'toml', 'xml', 'csv', 'svg', 'png', 'jpg', 'jpeg', 'gif', 'webp', 'pdf'])

export function workspacePath(value) {
  let decoded = String(value || '').trim()
  try { decoded = decodeURIComponent(decoded) } catch { /* keep the raw text */ }
  const text = decoded.replace(/^\.\//, '')
  if (!text || text.length > 240 || /[\s<>"'`\\]/.test(text)) return ''
  if (text.startsWith('/') || text.includes('..') || /^[a-z][a-z0-9+.-]*:/i.test(text)) return ''
  const extension = text.split('.').pop()?.toLowerCase() || ''
  if (!FILE_EXTENSIONS.has(extension)) return ''
  if (!/^(?:[\p{L}\p{N}_@.-]+\/)*[\p{L}\p{N}_@.-]+\.[\p{L}\p{N}]{1,12}$/u.test(text)) return ''
  return text
}

function decorateReferences(fragment) {
  for (const code of [...fragment.querySelectorAll('code')]) {
    if (code.closest('pre, a, button')) continue
    const path = workspacePath(code.textContent)
    if (!path) continue
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'message-file-ref'
    button.dataset.filePath = path
    button.textContent = code.textContent.trim()
    code.replaceWith(button)
  }
  for (const link of [...fragment.querySelectorAll('a[href]')]) {
    const href = link.getAttribute('href') || ''
    const path = workspacePath(href)
    if (path) {
      link.dataset.filePath = path
      link.classList.add('message-file-ref')
      continue
    }
    if (/^https?:\/\//i.test(href)) {
      link.dataset.linkUrl = href
      link.classList.add('message-link-ref')
    }
  }
}

export function renderMarkdown(content, mentionProfiles = []) {
  const html = DOMPurify.sanitize(marked.parse(String(content || ''), { breaks: true, gfm: true }))
  const fragment = DOMPurify.sanitize(html, { RETURN_DOM_FRAGMENT: true })
  if (mentionProfiles.length) decorateMentions(fragment, mentionProfiles)
  decorateReferences(fragment)
  const container = document.createElement('div')
  container.append(fragment)
  return container.innerHTML
}

function decorateMentions(fragment, mentionProfiles) {
  const aliases = mentionProfiles.flatMap(({ kind, label }) => (
    [...new Set([kind, label, String(label || '').replace(/\s+(?:code|cli|agent)$/iu, '')])]
      .filter(Boolean).map(alias => ({ kind, alias }))
  )).sort((left, right) => right.alias.length - left.alias.length)
  if (!aliases.length) return
  const pattern = new RegExp(`(^|[^A-Za-z0-9_@/\\\\])@(${aliases.map(({ alias }) => (
    alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  )).join('|')})(?![A-Za-z0-9_/-]|\\.[A-Za-z0-9])`, 'giu')
  const walker = document.createTreeWalker(fragment, NodeFilter.SHOW_TEXT)
  const nodes = []
  while (walker.nextNode()) {
    if (!walker.currentNode.parentElement?.closest('a, code, pre, blockquote')) nodes.push(walker.currentNode)
  }
  for (const node of nodes) {
    const text = node.textContent
    const matches = [...text.matchAll(pattern)]
    if (!matches.length) continue
    const replacement = document.createDocumentFragment()
    let cursor = 0
    for (const match of matches) {
      const start = match.index + match[1].length
      replacement.append(document.createTextNode(text.slice(cursor, start)))
      const mention = document.createElement('span')
      mention.className = 'agent-inline-mention'
      mention.dataset.agentKind = aliases.find(({ alias }) => alias.toLowerCase() === match[2].toLowerCase()).kind
      mention.textContent = `@${match[2]}`
      replacement.append(mention)
      cursor = start + match[2].length + 1
    }
    replacement.append(document.createTextNode(text.slice(cursor)))
    node.replaceWith(replacement)
  }
}
