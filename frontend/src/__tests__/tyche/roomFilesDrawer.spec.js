import { mount, flushPromises } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import RoomFilesDrawer from '../../components/RoomFilesDrawer.vue'
import { setLocale } from '../../i18n.js'

const cleanup = []
afterEach(() => { cleanup.splice(0).forEach(dispose => dispose()) })

function mountDrawer(overrides = {}) {
  setLocale('en')
  const api = {
    filesList: vi.fn(async () => ({
      entries: [
        { name: 'docs', kind: 'directory', size: 0, mtime: '2026-11-16T00:00:00Z' },
        { name: 'README.md', kind: 'file', size: 5, mtime: '2026-11-16T00:00:00Z' },
      ],
      hasMore: false,
    })),
    filesRead: vi.fn(async () => ({ kind: 'text', text: 'hello', totalBytes: 5, eof: true, encoding: 'utf-8' })),
    ...overrides,
  }
  const wrapper = mount(RoomFilesDrawer, {
    props: { api, roomId: 'room-1', width: 420 },
  })
  cleanup.push(() => wrapper.unmount())
  return { wrapper, api }
}

describe('room files drawer', () => {
  it('lists the room workspace and previews a selected file', async () => {
    const { wrapper, api } = mountDrawer()
    await flushPromises()
    expect(api.filesList).toHaveBeenCalledWith({ roomId: 'room-1', relPath: '' })
    expect(wrapper.get('.project-room-drawer').text()).toContain('Files')
    expect(wrapper.get('.workdir-tree').text()).toContain('README.md')

    await wrapper.get('.workdir-tree-file').trigger('click')
    await flushPromises()
    expect(api.filesRead).toHaveBeenCalledWith({ roomId: 'room-1', relPath: 'README.md' })
    expect(wrapper.get('.file-preview').text()).toContain('hello')
  })

  it('reveals a chat path and embeds a web link in the drawer', async () => {
    const show = vi.fn(async () => true)
    const hide = vi.fn(async () => true)
    window.tycheDesktop = { webPreview: { show, hide } }
    const { wrapper, api } = mountDrawer()
    await flushPromises()
    await wrapper.setProps({ previewRequest: { kind: 'file', path: 'docs/plan.md', token: 1 } })
    await flushPromises()
    expect(api.filesList).toHaveBeenCalledWith({ roomId: 'room-1', relPath: 'docs' })
    expect(api.filesRead).toHaveBeenCalledWith({ roomId: 'room-1', relPath: 'docs/plan.md' })
    expect(wrapper.get('.file-preview').text()).toContain('hello')

    await wrapper.setProps({ previewRequest: { kind: 'link', url: 'http://localhost:8080/', token: 2 } })
    await flushPromises()
    const host = wrapper.get('.web-preview-host').element
    host.getBoundingClientRect = () => ({ x: 800, y: 48, width: 360, height: 640, top: 48, left: 800, right: 1160, bottom: 688 })
    await wrapper.setProps({ previewRequest: { kind: 'link', url: 'http://localhost:8080/', token: 3 } })
    await flushPromises()
    expect(wrapper.get('.web-preview-url').element.value).toBe('http://localhost:8080/')
    await wrapper.get('.web-preview-url').setValue('example.com/docs')
    await wrapper.get('.web-preview-bar').trigger('submit')
    await flushPromises()
    expect(show).toHaveBeenCalledWith(expect.objectContaining({
      url: 'https://example.com/docs',
      reload: true,
    }))
    expect(show).toHaveBeenCalledWith(expect.objectContaining({
      url: 'http://localhost:8080/',
      bounds: { x: 800, y: 48, width: 360, height: 640 },
    }))
    await wrapper.get('.project-room-drawer-tabs button').trigger('click')
    await flushPromises()
    expect(hide).toHaveBeenCalled()
    delete window.tycheDesktop
  })

  it('emits close from the header and Escape', async () => {
    const { wrapper } = mountDrawer()
    await flushPromises()
    await wrapper.get('.project-room-drawer-header .icon-button').trigger('click')
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    expect(wrapper.emitted('close')).toHaveLength(2)
  })
})
