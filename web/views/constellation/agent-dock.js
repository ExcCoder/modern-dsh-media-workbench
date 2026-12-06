import { api } from '../../lib/api.js'
import { esc } from '../../lib/dom.js'
import { icon } from '../../lib/icons.js'
import { app, t } from '../../lib/state.js'

/**
 * 星图双态引导 & 创作 Agent 浮窗：
 * - 空画布时居中展示：4张高意图启动卡 + 内置模板 + 居中 Agent 输入框
 * - 有节点后缩为右下角「星图 Agent」药丸，展开后支持一句话生成或 @引用节点 扩展星图
 */
export function createAgentDock({
  emptyHost,
  dockHost,
  getGraph,
  onQuickCreateNode,
  onApplyTemplate,
  onApplyAgentGraph,
}) {
  let dialogOpen = false
  let busy = false
  let messages = []

  function renderEmptyState() {
    if (!emptyHost) return
    const graph = getGraph()
    const show = !graph || !graph.nodes.length
    emptyHost.hidden = !show
    if (!show) return

    emptyHost.innerHTML = `
      <div class="ce-wrap">
        <div class="ce-hint">${icon('cursor', 13)}<span>${esc(t('双击画布 · 创建节点，或从下方选择起点', 'Double-click canvas to add a node, or pick a starter'))}</span></div>
        <div class="ce-cards">
          <button type="button" class="ce-card" data-ce-node="prompt" style="--c:#d97757">
            <span class="ce-card-ic">${icon('spark', 18)}</span>
            <b>${esc(t('写一句提示', 'Prompt'))}</b>
          </button>
          <button type="button" class="ce-card" data-ce-node="write" style="--c:#b4833e">
            <span class="ce-card-ic">${icon('pen', 18)}</span>
            <b>${esc(t('撰写剧本/旁白', 'Write script'))}</b>
          </button>
          <button type="button" class="ce-card" data-ce-node="image" style="--c:#8a6fd1">
            <span class="ce-card-ic">${icon('image', 18)}</span>
            <b>${esc(t('生成图片', 'Create image'))}</b>
          </button>
          <button type="button" class="ce-card" data-ce-node="video" style="--c:#3f8f92">
            <span class="ce-card-ic">${icon('film', 18)}</span>
            <b>${esc(t('生成视频', 'Create video'))}</b>
          </button>
        </div>
        <div class="ce-tpls">
          <span>${esc(t('套用工作流：', 'Templates:'))}</span>
          <button type="button" data-ce-tpl="inspiration">${esc(t('灵感成片', 'Spark to frame'))}</button>
          <button type="button" data-ce-tpl="card">${esc(t('图文卡片', 'Postcard'))}</button>
          <button type="button" data-ce-tpl="video">${esc(t('短片分镜', 'Short film'))}</button>
        </div>
        <form class="ce-agent-bar" id="ce-agent-form">
          <span class="agent-orb" aria-hidden="true"></span>
          <input type="text" id="ce-agent-input" placeholder="${esc(t('告诉我你的创作诉求，直接为你搭建星图…', 'Describe your goal to auto-build a star map…'))}">
          <button type="submit" class="ce-agent-go" title="${esc(t('生成星图', 'Build graph'))}">${icon('arrowUp', 14)}</button>
        </form>
      </div>`

    emptyHost.querySelectorAll('[data-ce-node]').forEach(btn => {
      btn.addEventListener('click', () => onQuickCreateNode(btn.dataset.ceNode))
    })
    emptyHost.querySelectorAll('[data-ce-tpl]').forEach(btn => {
      btn.addEventListener('click', () => onApplyTemplate(btn.dataset.ceTpl))
    })
    const form = emptyHost.querySelector('#ce-agent-form')
    form?.addEventListener('submit', e => {
      e.preventDefault()
      const text = emptyHost.querySelector('#ce-agent-input')?.value?.trim()
      if (!text) {
        dialogOpen = true
        renderDock()
        return
      }
      void submitPrompt(text)
    })
  }

  function renderDock() {
    if (!dockHost) return
    const graph = getGraph()
    const hasNodes = Boolean(graph?.nodes?.length)
    dockHost.hidden = !hasNodes && !dialogOpen

    if (!dialogOpen) {
      dockHost.innerHTML = `
        <button type="button" class="agent-pill" id="agent-open-btn">
          <span>${esc(t('星图 Agent', 'Star Agent'))}</span>
          <span class="agent-orb" aria-hidden="true"></span>
        </button>`
      dockHost.querySelector('#agent-open-btn').addEventListener('click', () => {
        dialogOpen = true
        renderDock()
      })
      return
    }

    const nodeRefs = (graph?.nodes ?? []).slice(0, 6)
    dockHost.innerHTML = `
      <div class="agent-dialog">
        <div class="agent-head">
          <div class="agent-head-l">
            <span class="agent-orb" aria-hidden="true"></span>
            <strong>${esc(t('星图 Agent', 'Star Agent'))}</strong>
            <span class="agent-sub">${esc(app.model ? app.model.label : t('智能编排', 'Planner'))}</span>
          </div>
          <button type="button" class="icon-btn" id="agent-close-btn">${icon('x', 14)}</button>
        </div>
        <div class="agent-body" id="agent-body">
          ${messages.length ? messages.map(m => `<div class="agent-msg is-${m.role}">${esc(m.text)}</div>`).join('') : `
            <div class="agent-welcome">
              <p>${esc(t('用自然语言描述你想创作的内容，或点击下方快捷方式直接搭建工作流：', 'Describe what you want to create, or pick a starter:'))}</p>
              <div class="agent-presets">
                <button type="button" data-ag-preset="赛博朋克雨夜古城短片分镜，包含剧本扩写、关键帧图和 5 秒视频">${esc(t('雨夜古城短片流', 'Cyberpunk short'))}</button>
                <button type="button" data-ag-preset="水墨江南早晨的诗意配图与温柔旁白配音">${esc(t('水墨配图 + 配音', 'Ink art + voice'))}</button>
                <button type="button" data-ag-preset="极简治愈系晚霞海报文案与高清画面">${esc(t('极简图文海报流', 'Minimal poster'))}</button>
              </div>
            </div>`}
        </div>
        ${nodeRefs.length ? `<div class="agent-refs">${nodeRefs.map(n => `<button type="button" data-at-node="${esc(n.title || n.id)}">@${esc(n.title || n.type)}</button>`).join('')}</div>` : ''}
        <form class="agent-form" id="agent-form">
          <textarea id="agent-input" rows="2" placeholder="${esc(t('描述创作目标，或 @ 引用画布节点…', 'Describe goal or @ node…'))}" ${busy ? 'disabled' : ''}></textarea>
          <button type="submit" class="btn btn-small btn-primary" ${busy ? 'disabled' : ''}>${busy ? esc(t('规划中…', 'Planning…')) : icon('send', 13)}</button>
        </form>
      </div>`

    dockHost.querySelector('#agent-close-btn').addEventListener('click', () => {
      dialogOpen = false
      renderDock()
    })
    dockHost.querySelectorAll('[data-ag-preset]').forEach(btn => {
      btn.addEventListener('click', () => void submitPrompt(btn.dataset.agPreset))
    })
    dockHost.querySelectorAll('[data-at-node]').forEach(btn => {
      btn.addEventListener('click', () => {
        const input = dockHost.querySelector('#agent-input')
        if (!input) return
        input.value = `${input.value} @${btn.dataset.atNode} `.trimStart()
        input.focus()
      })
    })
    dockHost.querySelector('#agent-form').addEventListener('submit', e => {
      e.preventDefault()
      const text = dockHost.querySelector('#agent-input')?.value?.trim()
      if (text) void submitPrompt(text)
    })
  }

  async function submitPrompt(prompt) {
    if (busy) return
    busy = true
    dialogOpen = true
    messages.push({ role: 'user', text: prompt })
    renderDock()
    try {
      const data = await api('graph/agent', { prompt, graph: getGraph() })
      await onApplyAgentGraph(data.graph)
      messages.push({
        role: 'assistant',
        text: t(`已为你搭好「${data.graph.name}」工作流（共 ${data.graph.nodes.length} 个节点），可直接点节点调整或点右上角运行。`, `Built "${data.graph.name}" with ${data.graph.nodes.length} nodes.`),
      })
    } catch (err) {
      messages.push({ role: 'error', text: err.message })
      app.toast(err.message, 'error')
    } finally {
      busy = false
      renderEmptyState()
      renderDock()
    }
  }

  return {
    render() {
      renderEmptyState()
      renderDock()
    },
    openDialog() {
      dialogOpen = true
      renderDock()
    },
  }
}
