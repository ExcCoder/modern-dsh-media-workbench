import { fileUrl } from '../../lib/api.js'
import { esc } from '../../lib/dom.js'
import { icon } from '../../lib/icons.js'
import { app, t } from '../../lib/state.js'
import { NODE_TYPES, RATIOS, STYLES } from '../constellation-model.js'

/**
 * 渲染并定位「节点正下方附着式生成器抽屉」
 * 融合 LibTV 选中节点下方直接调节参数、风格与运行的能力，替代右侧常驻 Inspector。
 */
export function renderAttachedDrawer({
  host,
  canvasEl,
  graph,
  node,
  nodeEl,
  onFieldChange,
  onRunToHere,
  onRunOnly,
  onDuplicate,
  onDelete,
  onOpenAssetPicker,
  onOpenOutput,
  onSelectNode,
}) {
  if (!host || !graph || !node || !nodeEl) {
    if (host) {
      host.hidden = true
      host.innerHTML = ''
    }
    return
  }

  // 如果用户正在输入当前附着抽屉，避免整块重建导致光标丢失
  const activeField = document.activeElement?.closest?.('#attached-drawer')?.querySelector?.('[data-field]')
  const sameNode = host.dataset.nodeId === node.id
  if (sameNode && document.activeElement && host.contains(document.activeElement) && activeField) {
    positionAttachedDrawer(host, canvasEl, nodeEl)
    return
  }

  host.dataset.nodeId = node.id
  host.hidden = false
  const def = NODE_TYPES[node.type]
  const c = node.config ?? {}
  const incoming = (graph.edges ?? []).filter(e => e.to.node === node.id)

  const upstreamChips = incoming.map((edge, idx) => {
    const src = graph.nodes.find(n => n.id === edge.from.node)
    if (!src) return ''
    const sDef = NODE_TYPES[src.type]
    const label = src.title || sDef?.label || src.type
    const thumb = src.output?.kind === 'image' && src.output.file
      ? `<img src="${fileUrl(src.output.file)}" alt="">`
      : `<i>${idx + 1}</i>`
    return `<button type="button" class="ad-ref-chip" data-jump-node="${src.id}" title="${esc(t('点击定位上游节点', 'Focus upstream node'))}">${thumb}<span>${esc(label)}</span></button>`
  }).join('')

  const assetChip = c.assetFile
    ? `<span class="ad-ref-chip is-asset"><span>${esc(t('参考作品', 'Asset'))}: ${esc(c.assetFile.slice(0, 16))}</span><button type="button" data-clear-asset title="${esc(t('移除', 'Remove'))}">${icon('x', 11)}</button></span>`
    : ''

  let body = ''
  if (node.type === 'prompt' || node.type === 'note') {
    body = `
      <textarea class="ad-textarea" rows="3" data-field="text" placeholder="${esc(node.type === 'prompt' ? t('输入创意提示词，下游节点将自动读取…', 'Enter prompt text…') : t('写点创作备注…', 'Write a note…'))}">${esc(c.text ?? '')}</textarea>
      <div class="ad-foot">
        <span class="ad-meta">${esc(node.type === 'prompt' ? t('流程起点 · 文本输出', 'Source · Text out') : t('便签不参与执行', 'Note only'))}</span>
        ${actionButtonsHtml(node)}
      </div>`
  } else if (node.type === 'write') {
    body = `
      ${upstreamChips ? `<div class="ad-refs">${upstreamChips}</div>` : ''}
      <textarea class="ad-textarea" rows="3" data-field="instruction" placeholder="${esc(t('输入写作或分镜改写指令…', 'Writing instruction…'))}">${esc(c.instruction ?? '')}</textarea>
      <div class="ad-foot">
        <div class="ad-controls">
          <select class="ad-select" data-field="tone" title="${esc(t('文风', 'Tone'))}">
            ${['自然叙述', '克制冷静', '热烈', '幽默', '诗意', '硬朗'].map(v => `<option ${v === c.tone ? 'selected' : ''}>${v}</option>`).join('')}
          </select>
          <select class="ad-select" data-field="length" title="${esc(t('篇幅', 'Length'))}">
            ${[['short', '短 · 400字'], ['medium', '中 · 900字'], ['long', '长 · 1600字']].map(([v, l]) => `<option value="${v}" ${v === c.length ? 'selected' : ''}>${l}</option>`).join('')}
          </select>
        </div>
        ${actionButtonsHtml(node)}
      </div>`
  } else if (node.type === 'image') {
    body = `
      <div class="ad-style-strip" role="listbox" aria-label="${esc(t('风格指导', 'Style guide'))}">
        ${STYLES.map(s => `<button type="button" class="ad-style-chip ${c.style === s ? 'is-on' : ''}" data-pick-style="${esc(s)}">${esc(s)}</button>`).join('')}
      </div>
      <div class="ad-refs">
        ${upstreamChips}${assetChip}
        <button type="button" class="ad-tool-chip" data-pick-asset="image">${icon('folder', 12)}<span>${esc(t('从作品库引用', 'From library'))}</span></button>
      </div>
      <textarea class="ad-textarea" rows="2" data-field="prompt" placeholder="${esc(t('描述你想要生成的画面，或补充上游提示词细节…', 'Describe the image…'))}">${esc(c.prompt ?? '')}</textarea>
      <div class="ad-foot">
        <div class="ad-controls">
          <span class="ad-model-pill">${esc(app.settings?.image?.model || t('生图服务', 'Image model'))}</span>
          <select class="ad-select" data-field="ratio" title="${esc(t('画幅', 'Aspect ratio'))}">
            ${RATIOS.map(r => `<option value="${r}" ${r === c.ratio ? 'selected' : ''}>${r}</option>`).join('')}
          </select>
        </div>
        ${actionButtonsHtml(node)}
      </div>`
  } else if (node.type === 'video') {
    body = `
      <div class="ad-refs">
        ${upstreamChips}${assetChip}
        <button type="button" class="ad-tool-chip" data-pick-asset="image">${icon('folder', 12)}<span>${esc(t('选首帧图', 'Pick first frame'))}</span></button>
      </div>
      <textarea class="ad-textarea" rows="2" data-field="prompt" placeholder="${esc(t('描述镜头运动、光影变化或动作节奏…', 'Describe camera motion…'))}">${esc(c.prompt ?? '')}</textarea>
      <div class="ad-foot">
        <div class="ad-controls">
          <select class="ad-select" data-field="mode">
            <option value="auto" ${c.mode === 'auto' ? 'selected' : ''}>${esc(t('自动 (图/文生)', 'Auto'))}</option>
            <option value="text" ${c.mode === 'text' ? 'selected' : ''}>${esc(t('文生视频', 'Text2Vid'))}</option>
            <option value="storyboard" ${c.mode === 'storyboard' ? 'selected' : ''}>${esc(t('分镜短片', 'Storyboard'))}</option>
          </select>
          <select class="ad-select" data-field="duration">
            ${[5, 8, 10, 15].map(v => `<option value="${v}" ${Number(c.duration) === v ? 'selected' : ''}>${v}s</option>`).join('')}
          </select>
          <select class="ad-select" data-field="ratio">
            ${RATIOS.map(r => `<option value="${r}" ${r === c.ratio ? 'selected' : ''}>${r}</option>`).join('')}
          </select>
        </div>
        ${actionButtonsHtml(node)}
      </div>`
  } else if (node.type === 'voice') {
    body = `
      ${upstreamChips ? `<div class="ad-refs">${upstreamChips}</div>` : ''}
      <textarea class="ad-textarea" rows="2" data-field="text" placeholder="${esc(t('输入配音文本，或连接上游文本/写作节点…', 'Text to speak…'))}">${esc(c.text ?? '')}</textarea>
      <div class="ad-foot">
        <div class="ad-controls">
          <input class="ad-input" type="text" data-field="voice" value="${esc(c.voice ?? 'alloy')}" placeholder="alloy" title="${esc(t('音色 ID', 'Voice ID'))}">
          <select class="ad-select" data-field="format">
            ${['mp3', 'wav'].map(f => `<option value="${f}" ${f === c.format ? 'selected' : ''}>${f.toUpperCase()}</option>`).join('')}
          </select>
        </div>
        ${actionButtonsHtml(node)}
      </div>`
  } else if (node.type === 'preview') {
    body = `
      ${upstreamChips ? `<div class="ad-refs">${upstreamChips}</div>` : ''}
      <div class="ad-foot">
        <span class="ad-meta">${esc(t('汇总上游图像、视频、音频或长文结果', 'Aggregates upstream output'))}</span>
        <div class="ad-btns">
          ${node.output ? `<button type="button" class="btn btn-small btn-ghost" data-open-output>${icon('eye', 13)}${esc(t('看大图/详情', 'Inspect'))}</button>` : ''}
          <button type="button" class="btn btn-small btn-primary" data-run-here>${icon('play', 13)}${esc(t('运行到这里', 'Run to here'))}</button>
        </div>
      </div>`
  }

  host.innerHTML = `
    <div class="ad-head">
      <span class="ad-badge" style="--c:${def.color}"><i></i>${esc(node.title || def.label)}</span>
      ${node.error ? `<span class="ad-err" title="${esc(node.error)}">${esc(node.error)}</span>` : ''}
      <div class="ad-head-actions">
        ${node.output ? `<button type="button" class="icon-btn" data-open-output title="${esc(t('查看产出', 'View output'))}">${icon('eye', 14)}</button>` : ''}
        <button type="button" class="icon-btn" data-dup-node title="${esc(t('创建副本 (Ctrl+D)', 'Duplicate'))}">${icon('duplicate', 14)}</button>
        <button type="button" class="icon-btn danger-quiet" data-del-node title="${esc(t('删除 (Del)', 'Delete'))}">${icon('trash', 14)}</button>
      </div>
    </div>
    ${body}`

  positionAttachedDrawer(host, canvasEl, nodeEl)

  host.querySelectorAll('[data-field]').forEach(el => {
    const field = el.dataset.field
    const handler = () => onFieldChange(node, field, el.type === 'number' ? Number(el.value) : el.value)
    el.addEventListener(el.tagName === 'SELECT' ? 'change' : 'input', handler)
  })
  host.querySelectorAll('[data-pick-style]').forEach(btn => {
    btn.addEventListener('click', () => {
      host.querySelectorAll('[data-pick-style]').forEach(b => b.classList.toggle('is-on', b === btn))
      onFieldChange(node, 'style', btn.dataset.pickStyle)
    })
  })
  host.querySelectorAll('[data-jump-node]').forEach(btn => {
    btn.addEventListener('click', () => onSelectNode(btn.dataset.jumpNode))
  })
  host.querySelector('[data-pick-asset]')?.addEventListener('click', () => onOpenAssetPicker(node))
  host.querySelector('[data-clear-asset]')?.addEventListener('click', () => onFieldChange(node, 'assetFile', '', true))
  host.querySelector('[data-run-here]')?.addEventListener('click', () => onRunToHere(node.id))
  host.querySelector('[data-run-only]')?.addEventListener('click', () => onRunOnly(node.id))
  host.querySelector('[data-dup-node]')?.addEventListener('click', () => onDuplicate(node.id))
  host.querySelector('[data-del-node]')?.addEventListener('click', () => onDelete(node.id))
  host.querySelector('[data-open-output]')?.addEventListener('click', () => onOpenOutput(node))
}

function actionButtonsHtml(node) {
  if (node.type === 'note') return ''
  return `<div class="ad-btns">
    ${node.type !== 'prompt' ? `<button type="button" class="btn btn-small btn-ghost" data-run-only title="${esc(t('仅重跑当前节点', 'Rerun this node only'))}">${esc(t('单跑', 'Run 1'))}</button>` : ''}
    <button type="button" class="btn btn-small btn-primary" data-run-here>${icon('play', 12)}${esc(t('运行到这里', 'Run to here'))}</button>
  </div>`
}

export function positionAttachedDrawer(host, canvasEl, nodeEl) {
  if (!host || host.hidden || !canvasEl || !nodeEl) return
  const cRect = canvasEl.getBoundingClientRect()
  const nRect = nodeEl.getBoundingClientRect()
  const w = Math.min(440, Math.max(320, cRect.width - 28))
  const rawLeft = nRect.left - cRect.left + nRect.width / 2 - w / 2
  const left = Math.max(12, Math.min(rawLeft, cRect.width - w - 12))
  const drawerH = host.offsetHeight || 195
  let top = nRect.bottom - cRect.top + 12
  // 如果节点靠底边，则自动贴到节点上方避免被裁切
  if (top + drawerH > cRect.height - 48) {
    top = Math.max(12, nRect.top - cRect.top - drawerH - 36)
  }
  host.style.width = `${w}px`
  host.style.left = `${Math.round(left)}px`
  host.style.top = `${Math.round(top)}px`
}
