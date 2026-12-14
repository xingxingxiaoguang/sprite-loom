// Sample IDs are shared by the CLI and the optional visual workbench.
export const samples = {
  sprout: {
    label: '小芽机器人',
    actions: {
      motion: '行走循环',
      bursts: '多段形变',
      hold: '持续形变',
      pulse: '单帧形变',
      cheek: '脸颊形变',
      seam: '跨首尾形变',
      duet: '双段复核',
    },
  },
  morph: { label: '蘑菇合奏 · 无骨骼', actions: { motion: '形态键弹跳', squash: '挤压弹跳' } },
  airship: { label: '云帆飞艇', actions: { motion: '巡航循环' } },
}
export function actionsFor(model) {
  return { ...(samples[model]?.actions ?? { motion: '内置动画' }), drift: '纯平移', turn: '原地旋转' }
}
