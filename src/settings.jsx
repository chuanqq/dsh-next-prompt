import React, { useEffect, useState, useSyncExternalStore } from 'react'
import { ACCEPT_KEYS, acceptKeyLabel, LENGTH_PREFERENCES, LIMITS, PRESETS } from './config.js'
import { capabilities, chooseRoute, editSettings, routeId, validNumber } from './settings-model.js'
import css from './settings.css'

const PACKAGE = '@supaaa/dsh-next-prompt'
const NS = PACKAGE + '.settings'
const zh = {
  preset: '预测档位', quality: '高质量', balanced: '均衡', economy: '经济', custom: '自定义',
  summary: '{turns} 轮对话 · 最多 {count} 条 · 输入 {input} / 输出 {output} tokens',
  presetHint: '修改档位参数会自动转为自定义。切换档位保留模型和快捷键。更多上下文与思考可能增加费用和等待时间。',
  historyTurns: '对话轮数', candidates: '候选数量', memoryBudget: '目标与约束预算',
  lengthPreference: '长度偏好', detailed: '偏详细', auto: '自动', concise: '偏简短',
  detailedHint: '优先写清背景、具体诉求和关键条件。简单追问可以短一些，复杂任务可用多句话。',
  autoHint: '由模型根据当前任务和对话习惯决定篇幅。',
  conciseHint: '尽量简短，同时保留影响下一步的关键条件。',
  style: '会话语气', styleSamples: '风格采样条数', normal: '适度模仿', strong: '增强模仿',
  styleHint: '只分析本会话用户消息的常用开头、句长与标点，不跨会话存储。目标与约束预算计入总预算，设为 0 可关闭额外提取。',
  ranking: '候选排序', smartRank: '结合上下文重排', modelRank: '模型原始顺序',
  filter: '候选过滤', smartFilter: '区分讨论与执行', strictFilter: '严格关键词',
  guidance: '预测偏好（可选）', guideExample: '例如：给出设计后，我一般先问实际成本和兼容性。尽量用中文，保留专业术语。',
  guideHint: '会作为偏好随上下文发给所选模型，请勿填写隐私或密钥。',
  cycleKeys: '切换候选', buttons: '仅点击箭头', lastContext: '最近输入估算', rounds: '轮', usable: '有效候选',
  multiHint: '所有候选和思考共用一次输出预算。依据不足或过滤后，实际条数可能更少。',
  title: '下一句预测', enabled: '启用下一句预测',
  acceptKey: '采纳快捷键', clickOnly: '仅点击采纳', right: '右方向键 →',
  shortcutHint: '仅在输入框有可采纳的灰字时生效。Esc 忽略建议。',
  intro: '每轮最多额外请求一次模型，可能产生费用。采纳只会填入草稿。',
  model: '预测模型', follow: '跟随当前会话', refresh: '刷新模型和用量',
  routeHint: '所选模型会收到本会话的对话片段，以及已启用的目标、约束、语气特征和预测偏好。',
  noModels: '未获取到模型列表。可先跟随当前会话，或在 DSH 配置模型后刷新。',
  missing: '当前不可用', missingHint: '列表中没有已保存的模型。请选择可用模型或刷新列表。',
  thinking: '启用思考', effort: '思考强度', off: '已关闭', modelDefault: '模型默认',
  fallback: '跟随会话时，若所选强度不可用，将采用模型支持的最低思考档位。',
  defaultThinking: '该模型不支持显式关闭思考，关闭时将沿用服务商默认设置。',
  followThinking: '优先关闭思考。若会话模型不支持关闭，将沿用服务商默认设置。',
  noEffort: '此模型未提供可选的思考强度。', thinkingCost: '思考会占用输出预算。预算不足时可能得不到建议。',
  contextBudget: '上下文预算', maxOutputTokens: '最大输出', maxChars: '单条上限', chars: '字符',
  trigger: '触发方式', prefetch: '回复后预取', intent: '按需生成', delayMs: '触发延迟', timeoutMs: '请求超时',
  prefetchHint: '新回复结束后预取。已有对话若错过预取，可在空编辑区悬停或主动聚焦补触发。',
  intentHint: '有已完成的对话时，悬停或主动聚焦空编辑区才请求。仅打开页面不会生成。',
  lastResult: '最近一次预测',
  suggestion: '已生成建议', unavailable: '未找到可用的已完成回合', cancelled: '已取消',
  'no-route': '模型不可用，请刷新模型列表', 'no-context': '上下文不足或无需跟进',
  'provider-error': '调用失败，请检查模型配置', incomplete: '模型未完成回复',
  timeout: '请求超时，可关闭思考或增加超时时间', truncated: '达到输出上限，可关闭思考或增加最大输出',
  'no-suggestion': '模型未给出建议，或候选未通过过滤',
  budgetHint: '输入预算包含提示词，按文本估算。实际用量以服务商计费为准。',
  invalid: '请填写 {min} 至 {max} 的整数', usage: '本次运行', calls: '{count} 次请求', suggestions: '{count} 轮有建议',
  input: '输入 {count} tokens', output: '输出 {count} tokens', cache: '复用 {count} 次',
  save: '保存设置', saving: '保存中…', saved: '设置已保存', reset: '恢复默认', changed: '有未保存的更改',
  loading: '正在读取设置…', retry: '重试', loadError: '无法读取设置，请检查 DSH 连接后重试。',
  saveError: '保存失败。请检查模型和参数后重试。', refreshed: '已刷新模型和用量',
}
const en = {
  preset: 'Prediction preset', quality: 'Quality', balanced: 'Balanced', economy: 'Economy', custom: 'Custom',
  summary: '{turns} turns · Up to {count} suggestions · {input} in / {output} out (tokens)',
  presetHint: 'Editing a preset creates a custom profile. The model and shortcuts stay unchanged. More context and reasoning can increase cost and latency.',
  historyTurns: 'Conversation turns', candidates: 'Suggestions', memoryBudget: 'Goal and constraints',
  lengthPreference: 'Length preference', detailed: 'Detailed', auto: 'Automatic', concise: 'Concise',
  detailedHint: 'Include relevant context, the request and key constraints. Simple questions can be short, complex requests can use several sentences.',
  autoHint: 'Let the model choose the length based on the task and conversation.',
  conciseHint: 'Keep it short while preserving important conditions.',
  style: 'Session style', styleSamples: 'Style samples', normal: 'Moderate', strong: 'Strong',
  styleHint: 'Learn common openings, length and punctuation in this thread only. The goal budget is part of the input limit. Set it to 0 to skip extra extraction.',
  ranking: 'Ranking', smartRank: 'Contextual ranking', modelRank: 'Model order',
  filter: 'Filtering', smartFilter: 'Distinguish discussion from action', strictFilter: 'Strict keywords',
  guidance: 'Prediction preferences (optional)', guideExample: 'After a design I usually ask about cost and compatibility.',
  guideHint: 'Shared with the selected model. Do not include personal information or credentials.',
  cycleKeys: 'Cycle suggestions', buttons: 'Buttons only', lastContext: 'Last estimated input', rounds: 'turns', usable: 'Candidates',
  multiHint: 'Suggestions and reasoning share one output budget. Limited context or filtering can reduce the count.',
  title: 'Next prompt', enabled: 'Suggest my next prompt',
  acceptKey: 'Accept shortcut', clickOnly: 'Button only', right: 'Right arrow →',
  shortcutHint: 'Active only when a suggestion is visible. Esc dismisses it.',
  intro: 'Up to one extra model request per turn. Charges may apply. Accepting only fills the draft.',
  model: 'Prediction model', follow: 'Use the current session model', refresh: 'Refresh models and usage',
  routeHint: 'The selected model receives excerpts from this thread, plus enabled goal, constraint, style and preference data.',
  noModels: 'No models found. Use the session model or configure models in DSH and refresh.',
  missing: 'Unavailable', missingHint: 'The saved model is missing. Choose an available model or refresh the list.',
  thinking: 'Enable thinking', effort: 'Reasoning effort', off: 'Off', modelDefault: 'Model default',
  fallback: 'If the session model lacks the selected level, the lowest supported reasoning level will be used.',
  defaultThinking: 'This model cannot explicitly disable thinking. Turning it off uses the provider default.',
  followThinking: 'Disable thinking when supported. Otherwise use the provider default.',
  noEffort: 'This model has no selectable reasoning levels.', thinkingCost: 'Thinking uses output tokens. A small budget may leave no room for a suggestion.',
  contextBudget: 'Context budget', maxOutputTokens: 'Max output', maxChars: 'Limit per draft', chars: 'characters',
  trigger: 'Trigger', prefetch: 'After a reply', intent: 'On demand', delayMs: 'Delay', timeoutMs: 'Timeout',
  prefetchHint: 'Prefetch after a new reply. Hover or focus an empty editor to catch up on a missed turn.',
  intentHint: 'Wait for a deliberate hover or focus in a thread with a completed reply. Opening it alone makes no request.',
  lastResult: 'Last prediction',
  suggestion: 'Suggestion ready', unavailable: 'No eligible completed turn', cancelled: 'Cancelled',
  'no-route': 'Model unavailable. Refresh the list.', 'no-context': 'Insufficient context or no follow-up needed',
  'provider-error': 'Check model configuration', incomplete: 'Incomplete response',
  timeout: 'Timed out. Disable thinking or increase the timeout.', truncated: 'Output limit reached. Disable thinking or increase the token limit.',
  'no-suggestion': 'The model abstained or the suggestion was filtered out',
  budgetHint: 'The estimated input budget includes instructions. Actual usage depends on the provider.',
  invalid: 'Enter a whole number from {min} to {max}', usage: 'Since startup', calls: '{count} requests', suggestions: '{count} rounds with suggestions',
  input: '{count} input tokens', output: '{count} output tokens', cache: '{count} reuses',
  save: 'Save settings', saving: 'Saving…', saved: 'Settings saved', reset: 'Restore defaults', changed: 'Unsaved changes',
  loading: 'Loading settings…', retry: 'Retry', loadError: 'Could not load settings. Check your DSH connection and try again.',
  saveError: 'Could not save settings. Check the model and parameters and try again.', refreshed: 'Models and usage refreshed',
}

function Toggle({ text, name, checked, disabled, onChange }) {
  return (
    <label className="cqq-dnp-toggle">
      <span>{text}</span>
      <input type="checkbox" role="switch" name={name} checked={checked} disabled={disabled}
        onChange={event => onChange(event.target.checked)} />
    </label>
  )
}

function Numeric({ t, field, unit, draft, edit }) {
  const [min, max] = LIMITS[field]
  const invalid = !validNumber(field, draft[field])
  return (
    <label>
      <span>{t(field)} <small>{unit}</small></span>
      <input type="number" name={field} min={min} max={max} step={1} required aria-invalid={invalid}
        value={draft[field]} onChange={event => edit({ [field]: event.target.value === '' ? '' : event.target.valueAsNumber })} />
      {invalid && <small className="cqq-dnp-error">{t('invalid', { min, max })}</small>}
    </label>
  )
}

function Suggestions({ t, draft, edit }) {
  const [min, max] = LIMITS.candidates
  return (
    <section className="cqq-dnp-group">
      <div className="cqq-dnp-line">
        <span>{t('candidates')}</span>
        <div className="cqq-dnp-count" role="group" aria-label={t('candidates')}>
          {Array.from({ length: max - min + 1 }, (_, i) => i + min).map(n => (
            <button key={n} type="button" aria-pressed={draft.candidates === n}
              onClick={() => edit({ candidates: n })}>{n}</button>
          ))}
        </div>
      </div>
      <div className="cqq-dnp-grid">
        <label>
          <span>{t('lengthPreference')}</span>
          <select name="lengthPreference" value={draft.lengthPreference}
            onChange={e => edit({ lengthPreference: e.target.value })}>
            {LENGTH_PREFERENCES.map(key => <option key={key} value={key}>{t(key)}</option>)}
          </select>
        </label>
        <Numeric t={t} draft={draft} edit={edit} field="maxChars" unit={t('chars')} />
        <Numeric t={t} draft={draft} edit={edit} field="maxOutputTokens" unit="tokens" />
      </div>
      <p>{t(draft.lengthPreference + 'Hint')} {t('multiHint')}</p>
    </section>
  )
}

function Usage({ t, stats }) {
  if (!stats) return null
  return (
    <div className="cqq-dnp-usage">
      <b>{t('usage')}</b>
      {[['calls', 'calls'], ['suggestions', 'suggestions'], ['input', 'inputTokens'], ['output', 'outputTokens'], ['cache', 'cacheHits']].map(([key, field]) =>
        <span key={key}>{t(key, { count: stats[field].toLocaleString() })}</span>)}
      {stats.lastOutcome && <span className="cqq-dnp-last-outcome">{t('lastResult')} · {t(stats.lastOutcome)}</span>}
      {!!stats.lastTurns && <span>{t('lastContext')} ≈ {stats.lastInputEstimate} tokens · {stats.lastTurns} {t('rounds')} · {t('usable')} {stats.lastCandidates ?? 0}</span>}
    </div>
  )
}

function Settings({ t, api, view }) {
  const current = useSyncExternalStore(api.subscribe, api.getSettings)
  const [data, setData] = useState(null)
  const [edits, setEdits] = useState({})
  const [refresh, setRefresh] = useState(0)
  const [status, setStatus] = useState('loading')
  const busy = status === 'loading' || status === 'saving'
  const failed = status === 'loadError' || status === 'saveError'

  useEffect(() => {
    let active = true
    api.load().then(result => {
      if (!active) return
      setData(result)
      setStatus(refresh ? 'refreshed' : '')
    }, () => { if (active) setStatus('loadError') })
    return () => { active = false }
  }, [api, refresh])

  const reload = () => { setStatus('loading'); setRefresh(value => value + 1) }
  if (!data) return (
    <div className="cqq-dnp-settings" role={failed ? 'alert' : 'status'}>
      <style>{css}</style>
      <span>{t(status)}</span>
      {failed && <button type="button" onClick={reload}>{t('retry')}</button>}
    </div>
  )

  const { models, defaults, stats } = data
  const saved = current ?? data.settings
  const draft = { ...saved, ...edits }
  const dirty = Object.keys(edits).some(key => draft[key] !== saved[key])
  const { choices, effort, missing, canDisable } = capabilities(models, draft)
  const invalid = Object.keys(LIMITS).some(key => !validNumber(key, draft[key]))
  const activeEffort = draft.thinking && !!effort
  const edit = patch => {
    setStatus('')
    setEdits(old => {
      const next = { ...old, ...editSettings({ ...saved, ...old }, patch) }
      for (const key of Object.keys(next)) if (next[key] === saved[key]) delete next[key]
      return next
    })
  }
  async function save(event) {
    event.preventDefault()
    if (!dirty || busy || invalid || (missing && draft.enabled)) return
    setStatus('saving')
    try {
      const settings = await api.save(draft)
      setData(old => ({ ...old, settings }))
      setEdits({})
      setStatus('saved')
    } catch {
      setStatus('saveError')
    }
  }
  const numberProps = { t, draft, edit }
  return (
    <form className="cqq-dnp-settings" aria-label={t('title')} onSubmit={save} noValidate>
      <style>{css}</style>
      {view !== 'page' && <h2>{t('title')}</h2>}
      <fieldset disabled={busy}>
        <section className="cqq-dnp-group">
          <Toggle name="enabled" text={t('enabled')} checked={draft.enabled} onChange={enabled => edit({ enabled })} />
          <p>{t('intro')}</p>
          <div className="cqq-dnp-presets" role="group" aria-label={t('preset')}>
            {[...Object.keys(PRESETS), 'custom'].map(key => (
              <button key={key} type="button" aria-pressed={draft.preset === key}
                onClick={() => edit({ preset: key })}>{t(key)}</button>
            ))}
          </div>
          {!invalid && <p className="cqq-dnp-summary">{t('summary', {
            turns: draft.historyTurns, count: draft.candidates,
            input: draft.contextBudget.toLocaleString(), output: draft.maxOutputTokens.toLocaleString(),
          })}</p>}
          <p>{t('presetHint')}</p>
        </section>
        <Suggestions {...numberProps} />
        <section className="cqq-dnp-group">
          <label className="cqq-dnp-line">
            <span>{t('acceptKey')}</span>
            <select name="acceptKey" aria-label={t('acceptKey')} value={draft.acceptKey}
              onChange={event => edit({ acceptKey: event.target.value })}>
              {ACCEPT_KEYS.map(key => <option key={key} value={key}>
                {key === 'none' ? t('clickOnly') : key === 'ArrowRight' ? t('right') : acceptKeyLabel(key)}
              </option>)}
            </select>
          </label>
          <p>{t('shortcutHint')}</p>
          <label className="cqq-dnp-line">
            <span>{t('cycleKeys')}</span>
            <select name="cycleKeys" value={draft.cycleKeys} onChange={e => edit({ cycleKeys: e.target.value })}>
              <option value="alt">Alt + ↑ / ↓</option>
              <option value="ctrl">Ctrl + ↑ / ↓</option>
              <option value="none">{t('buttons')}</option>
            </select>
          </label>
        </section>
        <section className="cqq-dnp-group">
          <div className="cqq-dnp-line">
            <span>{t('model')}</span>
            <button className="cqq-dnp-refresh" type="button" onClick={reload}>{t('refresh')}</button>
          </div>
          <select name="model" value={routeId(draft)} aria-label={t('model')}
            onChange={event => edit(chooseRoute(models, draft, event.target.value))}>
            <option value="">{t('follow')}</option>
            {missing && <option disabled value={routeId(draft)}>{draft.provider} / {draft.model} · {t('missing')}</option>}
            {models.map(model => <option key={routeId(model)} value={routeId(model)}>{model.label || model.model} · {model.provider}</option>)}
          </select>
          <p className={missing ? 'cqq-dnp-error' : ''}>{t(missing ? 'missingHint' : models.length ? 'routeHint' : 'noModels')}</p>
          <div className="cqq-dnp-grid cqq-dnp-reasoning">
            <Toggle name="thinking" text={t('thinking')} disabled={missing || !choices.length}
              checked={activeEffort} onChange={thinking => edit({ thinking, effort })} />
            <label className="cqq-dnp-line">
              <span>{t('effort')}</span>
              <select name="effort" disabled={!activeEffort} value={activeEffort ? effort : ''}
                onChange={event => edit({ effort: event.target.value })}>
                {activeEffort
                  ? choices.map(level => <option key={level} value={level}>{level}</option>)
                  : <option value="">{t(!draft.model || canDisable ? 'off' : 'modelDefault')}</option>}
              </select>
            </label>
          </div>
          {!missing && <p>
            {activeEffort
              ? [!draft.model && t('fallback'), t('thinkingCost')].filter(Boolean).join(' ')
              : !draft.model ? t('followThinking') : !canDisable ? t('defaultThinking') : !choices.length ? t('noEffort') : null}
          </p>}
        </section>
        <section className="cqq-dnp-group">
          <div className="cqq-dnp-grid">
            <Numeric {...numberProps} field="historyTurns" />
            <Numeric {...numberProps} field="contextBudget" unit="tokens" />
            <Numeric {...numberProps} field="memoryBudget" unit="tokens" />
          </div>
          <p>{t('budgetHint')}</p>
          <div className="cqq-dnp-grid cqq-dnp-reasoning">
            <label><span>{t('style')}</span>
              <select name="style" value={draft.style} onChange={e => edit({ style: e.target.value })}>
                {['off', 'normal', 'strong'].map(key => <option key={key} value={key}>{t(key)}</option>)}
              </select>
            </label>
            <Numeric {...numberProps} field="styleSamples" />
          </div>
          <p>{t('styleHint')}</p>
          <div className="cqq-dnp-grid cqq-dnp-reasoning">
            <label><span>{t('ranking')}</span>
              <select name="ranking" value={draft.ranking} onChange={e => edit({ ranking: e.target.value })}>
                <option value="smart">{t('smartRank')}</option>
                <option value="model">{t('modelRank')}</option>
              </select>
            </label>
            <label><span>{t('filter')}</span>
              <select name="filter" value={draft.filter} onChange={e => edit({ filter: e.target.value })}>
                <option value="smart">{t('smartFilter')}</option>
                <option value="strict">{t('strictFilter')}</option>
              </select>
            </label>
          </div>
          <label><span>{t('guidance')} · {draft.guidance.length}/500</span>
            <textarea name="guidance" rows={2} value={draft.guidance} maxLength={500}
              placeholder={t('guideExample')} onChange={e => edit({ guidance: e.target.value })} />
          </label>
          <p>{t('guideHint')}</p>
        </section>
        <section className="cqq-dnp-group">
          <div className="cqq-dnp-grid">
            <label>
              <span>{t('trigger')}</span>
              <select name="trigger" value={draft.trigger} onChange={event => edit({ trigger: event.target.value })}>
                <option value="prefetch">{t('prefetch')}</option>
                <option value="intent">{t('intent')}</option>
              </select>
            </label>
            <Numeric {...numberProps} field="delayMs" unit="ms" />
            <Numeric {...numberProps} field="timeoutMs" unit="ms" />
          </div>
          <p>{t(draft.trigger + 'Hint')}</p>
        </section>
      </fieldset>
      <Usage t={t} stats={stats} />
      <div className="cqq-dnp-actions">
        <span role={failed ? 'alert' : 'status'} className={failed ? 'cqq-dnp-error' : ''}>
          {status ? t(status) : dirty ? t('changed') : ''}
        </span>
        <button type="button" disabled={busy} onClick={() => edit({ ...defaults, customProfile: draft.customProfile })}>{t('reset')}</button>
        <button type="submit" disabled={!dirty || busy || invalid || (missing && draft.enabled)}>
          {t(status === 'saving' ? 'saving' : 'save')}
        </button>
      </div>
    </form>
  )
}

export function registerSettings(ctx, api) {
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'chuanqq-dsh-next-prompt: settings labels')
  const t = ctx.locale.bind(NS)
  const Panel = props => <Settings {...props} api={api} />
  for (const entry of [
    { name: 'plugins.bundle.config', key: PACKAGE },
    { name: 'settings.section', id: 'chuanqq-dsh-next-prompt', order: 64, label: () => t('title') },
  ]) {
    ctx.slots.inject(entry.name, () => ctx.slots.register({ ...entry, locale: NS }, Panel))
  }
}
