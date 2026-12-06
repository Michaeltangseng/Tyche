<template>
  <div class="project-room-drawer-layer" :class="{ drawer }">
    <button
      v-if="drawer"
      class="project-room-drawer-scrim"
      type="button"
      :aria-label="t('room.closeFiles')"
      @click="$emit('close')"
    />
    <aside
      ref="panelElement"
      class="project-room-drawer"
      :role="drawer ? 'dialog' : 'complementary'"
      :aria-modal="drawer ? 'true' : undefined"
      :aria-label="t('room.files')"
      :style="drawer ? undefined : { width: `${width}px` }"
      tabindex="-1"
    >
      <header class="project-room-drawer-header">
        <div class="project-room-drawer-tabs" role="tablist" :aria-label="t('room.files')">
          <button type="button" role="tab" :aria-selected="tab === 'files'" :class="{ active: tab === 'files' }" @click="tab = 'files'">{{ t('room.files') }}</button>
          <button type="button" role="tab" :aria-selected="tab === 'web'" :class="{ active: tab === 'web' }" @click="tab = 'web'">{{ t('room.webPreview') }}</button>
        </div>
        <button class="icon-button" type="button" :title="t('room.closeDrawer')" :aria-label="t('room.closeDrawer')" @click="$emit('close')">
          <CloseOutline />
        </button>
      </header>
      <section
        v-show="tab === 'files'"
        ref="filesPanel"
        class="project-room-drawer-body project-room-drawer-files"
        :class="{ 'preview-hidden': !previewVisible }"
      >
        <div class="file-panel-toolbar">
          <span>{{ t('room.files') }}</span>
          <button
            class="file-panel-toggle"
            type="button"
            :aria-pressed="String(previewVisible)"
            @click="previewVisible = !previewVisible"
          >
            <EyeOutline v-if="previewVisible" aria-hidden="true" />
            <EyeOffOutline v-else aria-hidden="true" />
            {{ previewVisible ? t('workdir.preview.hide') : t('workdir.preview.show') }}
          </button>
        </div>
        <WorkdirTree :controller="treeController" :style="treeStyle" />
        <div
          v-if="previewVisible"
          class="file-panel-resizer"
          role="separator"
          aria-orientation="horizontal"
          :aria-label="t('workdir.preview.resize')"
          @pointerdown.prevent="startFilePanelResize"
        />
        <FilePreview v-if="previewVisible" :controller="previewController" />
      </section>
      <section v-show="tab === 'web'" ref="webSection" class="project-room-drawer-body web-preview">
        <div class="web-preview-chrome">
          <div class="web-preview-tabs" role="tablist" :aria-label="t('room.webPreview')">
            <div
              v-for="page in pages"
              :key="page.id"
              class="web-preview-tab"
              role="tab"
              :aria-selected="page.id === activePageId"
              :class="{ active: page.id === activePageId }"
              :title="page.url || page.draft || t('room.webPreviewNewTab')"
              @click="selectPage(page.id)"
            >
              <span>{{ pageLabel(page) }}</span>
              <button
                class="web-preview-tab-close"
                type="button"
                :aria-label="t('room.webPreviewCloseTab')"
                :title="t('room.webPreviewCloseTab')"
                @click.stop="closePage(page.id)"
              >
                <CloseOutline aria-hidden="true" />
              </button>
            </div>
            <button
              class="web-preview-tab-add"
              type="button"
              :aria-label="t('room.webPreviewAdd')"
              :title="t('room.webPreviewAdd')"
              @click="addPage()"
            >
              <AddOutline aria-hidden="true" />
            </button>
          </div>
          <form class="web-preview-bar" @submit.prevent="commitWebDraft">
            <div class="web-preview-address">
              <input
                ref="webInput"
                v-model="webDraft"
                class="web-preview-url"
                type="text"
                spellcheck="false"
                autocomplete="off"
                :placeholder="t('room.webPreviewAddress')"
                :aria-label="t('room.webPreviewAddress')"
              />
              <button
                class="web-preview-external"
                type="button"
                :title="t('room.webPreviewOpen')"
                :aria-label="t('room.webPreviewOpen')"
                :disabled="!webDraft.trim()"
                @click="openWeb"
              >
                <OpenOutline aria-hidden="true" />
              </button>
            </div>
            <button class="web-preview-go" type="submit">{{ t('room.webPreviewGo') }}</button>
          </form>
        </div>
        <div class="web-preview-stage">
          <p v-show="!activeUrl" class="project-room-drawer-empty">{{ t('room.webPreviewEmpty') }}</p>
          <div v-show="activeUrl" ref="webHost" class="web-preview-host" />
        </div>
      </section>

      <div
        class="project-room-drawer-resize"
        role="separator"
        aria-orientation="vertical"
        :aria-label="t('room.drawerResize')"
        @pointerdown.prevent="startResize"
      />
    </aside>
  </div>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { AddOutline, CloseOutline, EyeOffOutline, EyeOutline, OpenOutline } from '@vicons/ionicons5'
import { desktopApi } from '../desktop.js'
import { t } from '../i18n.js'
import { useWorkdirTree } from '../composables/useWorkdirTree.js'
import WorkdirTree from './workdir/WorkdirTree.vue'
import FilePreview from './workdir/FilePreview.vue'

const props = defineProps({
  api: { type: Object, required: true },
  roomId: { type: String, required: true },
  width: { type: Number, default: 420 },
  previewRequest: { type: Object, default: null },
})
const emit = defineEmits(['close', 'resize'])

const panelElement = ref(null)
const filesPanel = ref(null)
const drawer = ref(false)
let drawerMediaQuery = null
const previewVisible = ref(true)
const tab = ref('files')
const pages = ref([])
const activePageId = ref('')
const pendingDraft = ref('')
const webSection = ref(null)
const webInput = ref(null)
const webHost = ref(null)
let webObserver = null
let pageSeq = 0
const treeHeight = ref(42)
let resizeState = null
let fileResizeState = null
let resizeFrame = 0
let fileResizeFrame = 0
const treeStyle = computed(() => (
  previewVisible.value
    ? { flex: `0 0 ${treeHeight.value}%`, height: `${treeHeight.value}%` }
    : { flex: '1 1 auto', height: 'auto' }
))

const roomScope = computed(() => props.roomId)
const fileApi = {
  list: input => props.api.filesList({
    roomId: props.roomId,
    relPath: input.relPath || '',
    ...(input.cursor ? { cursor: input.cursor } : {}),
  }),
  read: input => props.api.filesRead({
    roomId: props.roomId,
    relPath: input.relPath,
    ...(input.offset !== undefined ? { offset: input.offset } : {}),
    ...(input.length !== undefined ? { length: input.length } : {}),
  }),
}
const tree = useWorkdirTree({ projectId: roomScope, api: fileApi })
const treeController = {
  error: tree.error,
  expanded: tree.expanded,
  loading: tree.loading,
  rows: tree.visibleRows,
  select: async (path) => { await tree.readFile(path) },
  selected: tree.selected,
  t,
  toggle: tree.toggle,
}
const previewController = {
  error: tree.error,
  loadMorePreview: tree.loadMorePreview,
  loading: tree.loading,
  preview: tree.preview,
  t,
}

const MIN_WIDTH = 280
const MAX_WIDTH = 760

function renderedWidth() {
  const value = Number(panelElement.value?.getBoundingClientRect?.().width)
  return Number.isFinite(value) && value > 0 ? Math.round(value) : props.width
}

function startResize(event) {
  resizeState = { startX: event.clientX, lastX: event.clientX, startWidth: renderedWidth() }
  document.body.classList.add('drawer-resizing')
  window.addEventListener('pointermove', handleResize)
  window.addEventListener('pointerup', finishResize, { once: true })
  window.addEventListener('pointercancel', finishResize, { once: true })
  window.addEventListener('blur', finishResize, { once: true })
}

function handleResize(event) {
  if (!resizeState) return
  resizeState.lastX = event.clientX
  if (resizeFrame) return
  resizeFrame = requestAnimationFrame(() => {
    resizeFrame = 0
    if (!resizeState) return
    const width = Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, resizeState.startWidth + (resizeState.startX - resizeState.lastX)))
    emit('resize', width)
  })
}

function finishResize() {
  if (!resizeState) return
  const width = Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, resizeState.startWidth + (resizeState.startX - resizeState.lastX)))
  window.removeEventListener('pointermove', handleResize)
  window.removeEventListener('pointerup', finishResize)
  window.removeEventListener('pointercancel', finishResize)
  window.removeEventListener('blur', finishResize)
  if (resizeFrame) cancelAnimationFrame(resizeFrame)
  resizeFrame = 0
  resizeState = null
  document.body.classList.remove('drawer-resizing')
  emit('resize', width)
}

function startFilePanelResize(event) {
  const rect = filesPanel.value?.getBoundingClientRect?.()
  if (!rect?.height) return
  fileResizeState = {
    startY: event.clientY,
    lastY: event.clientY,
    startHeight: treeHeight.value,
    panelHeight: rect.height,
  }
  document.body.classList.add('file-panel-resizing')
  window.addEventListener('pointermove', handleFilePanelResize)
  window.addEventListener('pointerup', finishFilePanelResize)
  window.addEventListener('pointercancel', finishFilePanelResize)
}

function handleFilePanelResize(event) {
  if (!fileResizeState) return
  fileResizeState.lastY = event.clientY
  if (fileResizeFrame) return
  fileResizeFrame = requestAnimationFrame(() => {
    fileResizeFrame = 0
    if (!fileResizeState) return
    const delta = ((fileResizeState.lastY - fileResizeState.startY) / fileResizeState.panelHeight) * 100
    treeHeight.value = Math.min(72, Math.max(20, fileResizeState.startHeight + delta))
  })
}

function finishFilePanelResize() {
  window.removeEventListener('pointermove', handleFilePanelResize)
  window.removeEventListener('pointerup', finishFilePanelResize)
  window.removeEventListener('pointercancel', finishFilePanelResize)
  if (fileResizeFrame) cancelAnimationFrame(fileResizeFrame)
  fileResizeFrame = 0
  fileResizeState = null
  document.body.classList.remove('file-panel-resizing')
}

function handleEscape(event) {
  if (event.key !== 'Escape') return
  event.preventDefault()
  event.stopPropagation()
  emit('close')
}

function syncDrawerMode() {
  drawer.value = drawerMediaQuery?.matches === true
}

watch(drawer, (value) => {
  document.body.classList.toggle('project-room-drawer-open', value)
})

const activePage = computed(() => pages.value.find(page => page.id === activePageId.value) || null)
const activeUrl = computed(() => activePage.value?.url || '')
const webDraft = computed({
  get: () => activePage.value?.draft ?? pendingDraft.value,
  set: (value) => {
    if (activePage.value) activePage.value.draft = value
    else pendingDraft.value = value
  },
})

function pageLabel(page) {
  const text = String(page?.url || page?.draft || '').trim()
  if (!text) return t('room.webPreviewNewTab')
  try { return new URL(normalizedWebUrl(text) || text).host || text } catch { return text }
}

function createPage(draft = '') {
  const page = { id: `web-${++pageSeq}`, url: '', draft }
  pages.value = [...pages.value, page]
  activePageId.value = page.id
  pendingDraft.value = ''
  return page
}

function selectPage(id) {
  if (!pages.value.some(page => page.id === id)) return
  activePageId.value = id
  void nextTick().then(() => syncWebPreview())
}

function addPage(draft = '') {
  createPage(draft)
  void nextTick().then(() => webInput.value?.focus?.())
}

function closePage(id) {
  const index = pages.value.findIndex(page => page.id === id)
  if (index < 0) return
  pages.value = pages.value.filter(page => page.id !== id)
  if (activePageId.value === id) {
    const next = pages.value[index] || pages.value[index - 1] || null
    activePageId.value = next?.id || ''
  }
  void desktopApi()?.webPreview?.close?.({ id })
  void nextTick().then(() => syncWebPreview())
}

function normalizedWebUrl(value) {
  const text = String(value || '').trim()
  if (!text) return ''
  const withScheme = /^https?:\/\//i.test(text)
    ? text
    : /^(localhost|127\.0\.0\.1)(:|\/|$)/i.test(text) ? `http://${text}` : `https://${text}`
  try {
    const url = new URL(withScheme)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return ''
    if (url.username || url.password) return ''
    return url.href
  } catch { return '' }
}

function commitWebDraft() {
  const next = normalizedWebUrl(webDraft.value)
  if (!next) return
  const page = activePage.value || createPage(next)
  page.draft = next
  page.url = next
  void nextTick().then(() => syncWebPreview({ reload: true }))
}

function openWeb() {
  const next = normalizedWebUrl(webDraft.value)
  if (!next) return
  window.open(next, '_blank', 'noopener,noreferrer')
}

function webBounds() {
  const rect = webHost.value?.getBoundingClientRect?.()
  if (!rect || rect.width < 40 || rect.height < 40) return null
  const x = Math.floor(rect.left)
  const y = Math.floor(rect.top)
  return {
    x,
    y,
    width: Math.max(1, Math.ceil(rect.right) - x),
    height: Math.max(1, Math.ceil(rect.bottom) - y),
  }
}

async function syncWebPreview(options = {}) {
  const api = desktopApi()?.webPreview
  if (!api) return
  const page = activePage.value
  if (tab.value !== 'web' || !page?.url) {
    await api.hide?.()
    return
  }
  const bounds = webBounds()
  if (!bounds) return
  await api.show?.({ id: page.id, url: page.url, bounds, reload: options.reload === true })
}

async function applyPreviewRequest(request) {
  if (request?.kind === 'file' && request.path) {
    tab.value = 'files'
    previewVisible.value = true
    await tree.revealFile(request.path)
    await syncWebPreview()
    return
  }
  if (request?.kind === 'link' && /^https?:\/\//i.test(request.url || '')) {
    tab.value = 'web'
    const url = request.url
    const existing = pages.value.find(page => page.url === url)
    const page = existing || createPage(url)
    page.draft = url
    page.url = url
    activePageId.value = page.id
    await nextTick()
    await syncWebPreview()
  }
}

watch(() => props.previewRequest, request => { void applyPreviewRequest(request) }, { immediate: true })
watch(tab, () => { void syncWebPreview() })
watch(webHost, (element) => {
  webObserver?.disconnect?.()
  webObserver = null
  if (!element || typeof ResizeObserver !== 'function') return
  webObserver = new ResizeObserver(() => { void syncWebPreview() })
  webObserver.observe(element)
  void syncWebPreview()
})

onMounted(() => {
  drawerMediaQuery = window.matchMedia?.('(max-width: 1179px)') || null
  drawerMediaQuery?.addEventListener?.('change', syncDrawerMode)
  syncDrawerMode()
  panelElement.value?.focus?.()
  window.addEventListener('keydown', handleEscape)
  window.addEventListener('resize', syncWebPreview)
  if (typeof ResizeObserver === 'function' && webHost.value) {
    webObserver = new ResizeObserver(() => { void syncWebPreview() })
    webObserver.observe(webHost.value)
  }
  ensureFiles()
})

let filesLoaded = false
function ensureFiles() {
  if (filesLoaded) return
  filesLoaded = true
  void tree.loadDirectory('')
}

onBeforeUnmount(() => {
  drawerMediaQuery?.removeEventListener?.('change', syncDrawerMode)
  document.body.classList.remove('project-room-drawer-open')
  window.removeEventListener('pointermove', handleResize)
  window.removeEventListener('pointerup', finishResize)
  window.removeEventListener('pointercancel', finishResize)
  window.removeEventListener('blur', finishResize)
  window.removeEventListener('pointermove', handleFilePanelResize)
  window.removeEventListener('pointerup', finishFilePanelResize)
  window.removeEventListener('pointercancel', finishFilePanelResize)
  window.removeEventListener('keydown', handleEscape)
  window.removeEventListener('resize', syncWebPreview)
  webObserver?.disconnect?.()
  void desktopApi()?.webPreview?.destroy?.()
  resizeState = null
  fileResizeState = null
  document.body.classList.remove('drawer-resizing')
  document.body.classList.remove('file-panel-resizing')
})
</script>

<style scoped>
.project-room-drawer-title { color: var(--text-soft); font-size: var(--text-sm); font-weight: 650; }
.web-preview {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  min-width: 0;
  padding: 0;
  overflow: hidden;
}
.web-preview-chrome { flex: 0 0 auto; min-width: 0; }
.web-preview-tabs {
  display: flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
  padding: 6px 8px 0;
  overflow-x: auto;
}
.web-preview-tab {
  flex: 0 1 168px;
  min-width: 72px;
  max-width: 168px;
  height: 28px;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 0 4px 0 8px;
  border: 1px solid transparent;
  border-radius: 8px 8px 0 0;
  background: transparent;
  color: var(--muted);
  font: inherit;
  font-size: var(--text-xs);
  cursor: pointer;
}
.web-preview-tab.active {
  border-color: var(--border);
  border-bottom-color: transparent;
  background: var(--surface);
  color: var(--text);
}
.web-preview-tab span {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  text-align: left;
}
.web-preview-tab-close,
.web-preview-tab-add {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--muted);
  cursor: pointer;
}
.web-preview-tab-close {
  width: 18px;
  height: 18px;
  border-radius: 4px;
}
.web-preview-tab-close:hover,
.web-preview-tab-add:hover { background: var(--surface-hover); color: var(--text); }
.web-preview-tab-close svg,
.web-preview-tab-add svg { width: 14px; height: 14px; }
.web-preview-tab-add {
  width: 28px;
  height: 28px;
  border-radius: 8px;
}
.web-preview-bar {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  padding: 6px 8px 8px;
}
.web-preview-address {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  height: 32px;
  padding: 0 2px 0 10px;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--surface);
}
.web-preview-address:focus-within { border-color: var(--border-strong); }
.web-preview-url {
  flex: 1;
  min-width: 0;
  height: 100%;
  margin: 0;
  padding: 0;
  border: 0;
  border-radius: 0;
  background: transparent;
  color: var(--text);
  font: inherit;
  font-size: var(--text-sm);
}
.web-preview-url:focus { outline: none; }
.web-preview-external {
  flex: 0 0 auto;
  width: 26px;
  height: 26px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--muted);
  cursor: pointer;
}
.web-preview-external:hover:not(:disabled),
.web-preview-external:focus-visible { background: var(--surface-hover); color: var(--text); }
.web-preview-external:disabled { opacity: 0.4; cursor: default; }
.web-preview-external svg { width: 15px; height: 15px; }
.web-preview-go {
  flex: 0 0 auto;
  height: 32px;
  padding: 0 10px;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--surface-raised);
  color: var(--text-soft);
  font: inherit;
  font-size: var(--text-sm);
  font-weight: 600;
  cursor: pointer;
}
.web-preview-go:hover { border-color: var(--border-strong); color: var(--text); }
.web-preview-stage {
  position: relative;
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
}
.web-preview .project-room-drawer-empty { padding: 12px 14px; }
.web-preview-host {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  border-radius: 0;
  background: transparent;
}
</style>
