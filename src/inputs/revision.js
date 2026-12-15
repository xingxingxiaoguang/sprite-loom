import { frameDuration, startUs } from '../timing.js'

const fields = {
  lock: [],
  details: ['details'],
  hold: ['id', 'frame', 'addUs'],
  poses: ['id', 'sourceSeconds'],
  choice: ['id', 'event', 'choice', 'direction'],
  undo: [],
  redo: [],
}

function change(project, previous, edit) {
  const { type, id, frame, addUs, sourceSeconds, event, choice } = edit
  if (type === 'details') {
    if (edit.details === undefined) throw Error('请提供 details')
    const reset = project.details?.pins || edit.details?.pins
    if (edit.details === null) delete project.details
    else project.details = edit.details
    // A new pixel decision must never inherit old motion approvals.
    if (reset) for (const action of project.actions) delete action.reviews
    return
  }
  if (type === 'lock') {
    if (project.framing) throw Error('取景已锁定')
    project.framing = previous.framing
    return
  }
  const item = project.actions.find((a) => a.id === id)
  if (!item) throw Error('未找到动作 ' + id)
  const { plan, frames } = previous.actions.find((a) => a.id === id)
  if (type === 'hold') {
    if (!Number.isInteger(frame) || frame < 1 || frame > frames || !Number.isSafeInteger(addUs) || addUs <= 0)
      throw Error('请指定从 1 开始的有效帧号与正整数 addUs')
    item.durationsUs = plan.endsUs.map((_, i) => frameDuration(plan, i) + (i + 1 === frame ? addUs : 0))
  } else if (type === 'poses') {
    if (!Array.isArray(sourceSeconds)) throw Error('请逐格指定 sourceSeconds')
    if (sourceSeconds.length === frames && sourceSeconds.every((t, i) => t === plan.sourceSeconds[i]))
      throw Error('源姿态时刻没有改变')
    delete item.includeEnd
    item.sourceSeconds = sourceSeconds
  } else {
    const target =
      edit.direction === undefined && previous.views.length === 1 ? previous.views[0].id : edit.direction
    if (!target) throw Error('四方向复核需要 direction')
    const review = previous.reviews.find((r) => r.id === id && r.direction === target)
    const e = review?.events[event - 1]
    if (!Number.isInteger(event) || !e || !['base', 'candidate', 'auto'].includes(choice))
      throw Error('动作 ' + id + ' 的复核事件或选择无效')
    if (choice === 'candidate' && e.status === 'unavailable') throw Error(id + ' 的候选不可用')
    if (e.choice === choice) throw Error('本次选择没有改变工程')
    const { schema, scope, direction, signature } = review
    const events = review.events.map(({ frames, runs, choice: old }, i) => ({
      frames,
      runs,
      choice: i + 1 === event ? choice : old,
    }))
    const reviews = (item.reviews ?? []).filter((r) => r.direction !== direction)
    if (events.some((e) => e.choice !== 'auto'))
      reviews.push({ id, direction, signature, schema, scope, events })
    if (reviews.length) item.reviews = reviews
    else delete item.reviews
  }
}

// Store editable inputs only. No links to prior directories, renders or fits.
export function revise(previous, project, history, edit) {
  const type = edit?.type
  if (
    typeof type !== 'string' ||
    !Object.hasOwn(fields, type) ||
    Object.keys(edit).some((k) => k !== 'type' && !fields[type].includes(k))
  )
    throw Error('改稿类型或字段无效')
  const { undo, redo } = history
  if (type === 'undo' || type === 'redo') {
    const entry = history[type].pop()
    if (!entry) throw Error(type === 'undo' ? '没有可撤销的选择' : '没有可重做的选择')
    const opposite = type === 'undo' ? redo : undo
    opposite.push({ project, edit: entry.edit })
    return entry
  }
  const next = structuredClone(project)
  change(next, previous, edit)
  if (JSON.stringify(next) === JSON.stringify(project)) throw Error('本次选择没有改变工程')
  undo.push({ project, edit })
  redo.length = 0
  return { project: next, edit }
}

// Compare logical dependencies before rendering. A new auto-fit affects
// every action, even if only one source pose was edited.
export function impact(plan, previous, edit) {
  return plan.views.flatMap(({ id }) => impactView(plan, previous, edit, id))
}
function impactView(plan, previous, edit, direction) {
  if (edit?.type === 'choice' && edit.direction !== undefined && edit.direction !== direction) return []
  const moved = previous && JSON.stringify(plan.framing) !== JSON.stringify(previous.framing)
  return plan.actions.flatMap((action) => {
    const { id, plan: clock } = action
    const old = previous?.actions.find((a) => a.id === id)
    if (!old) return [{ id, direction, reason: 'initial' }]
    if (moved && edit.id !== id)
      return [{ id, direction, reason: 'framing', check: ['fit', 'review', 'pixels'] }]
    if (edit.type === 'details') return [{ id, direction, reason: 'details', check: ['review', 'pixels'] }]
    if (edit.type === 'lock') return [{ id, direction, reason: 'lock' }]
    if (edit.id !== id) return []
    if (edit.type === 'hold') {
      const i = edit.frame - 1
      return [
        {
          id,
          direction,
          reason: 'display',
          frames: [edit.frame],
          sourceSeconds: clock.sourceSeconds[i],
          startUs: startUs(clock, i),
          beforeUs: frameDuration(old.plan, i),
          afterUs: frameDuration(clock, i),
          durationUs: clock.durationUs,
        },
      ]
    }
    if (edit.type === 'poses') {
      const frames = clock.sourceSeconds.flatMap((v, i) => (v !== old.plan.sourceSeconds[i] ? [i + 1] : []))
      return [
        {
          id,
          direction,
          reason: 'poses',
          frames,
          framingChanged: moved,
          check: ['framing', 'fit', 'review', 'pixels'],
        },
      ]
    }
    const r = previous.reviews.find((r) => r.id === id && r.direction === direction)
    const e = r.events[edit.event - 1]
    const frames = r.scope === 'clip' ? clock.endsUs.map((_, i) => i + 1) : e.frames
    return [{ id, direction, reason: 'choice', event: edit.event, scope: r.scope, frames }]
  })
}
