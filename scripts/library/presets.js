export const styles = {
  人形: [-0.77, 0.09],
  亡灵: [-0.74, 0.1],
  四足: [-1.07, 0.14],
  地行怪: [-0.68, 0.16],
  飞行生物: [-0.67, 0.18],
  机甲: [-0.8, 0.16],
  飞船: [-0.74, 0.56],
}
const labels = {
  Idle: '待机',
  Idle_2: '待机变式',
  Walk: '行走',
  Walking_A: '行走',
  Run: '跑步',
  Running_A: '跑步',
  Run_Back: '倒跑',
  Unarmed_Melee_Attack_Punch_A: '出拳',
  Unarmed_Melee_Attack_Kick: '踢击',
  Jump_Full_Short: '短跳',
  Punch_Right: '右拳',
  Kick_Left: '左踢',
  Roll: '翻滚',
  Wave: '挥手',
  Interact: '互动',
  Cheer: '欢呼',
  Dodge_Left: '侧闪',
  Spellcast_Long: '施法',
  Skeletons_Awaken_Standing: '苏醒',
  PickUp: '拾取',
  Pickup: '拾取',
  Jump: '跳跃',
  Punch: '出拳',
  Kick: '踢击',
  Victory: '胜利',
  RecieveHit: '受击',
  HitReact: '受击',
  HitRecieve: '受击',
  Gallop: '奔跑',
  Attack: '扑击',
  Attack_Headbutt: '顶撞',
  Attack_Kick: '后踢',
  Gallop_Jump: '奔跳',
  Eating: '进食',
  Idle_HitReact1: '受击',
  Duck: '蹲伏',
  Bite_Front: '扑咬',
  Dance: '舞蹈',
  Yes: '点头',
  No: '摇头',
  Hello: '招手',
  Flying_Idle: '悬停',
  Fast_Flying: '疾飞',
  Headbutt: '冲撞',
  Hover: '悬停',
  Cruise: '巡航',
  Boost: '加速',
  Bank: '倾转',
  Evade: '闪避',
}
function tag(name, ship) {
  if (ship) return '飞行'
  if (/Attack|Punch|Kick|Headbutt|Bite|Spellcast/.test(name)) return '攻击'
  if (/Hit/.test(name)) return '受击'
  if (/Walk/.test(name)) return '行走'
  if (/Run|Gallop$/.test(name)) return '跑步'
  if (/Jump/.test(name)) return '跳跃'
  if (/Flying/.test(name)) return '飞行'
  if (/^Idle/.test(name)) return '待机'
  return '其他'
}

export function describeClip(entry, name, duration) {
  if (!labels[name] || !(duration > 0)) throw Error(entry.id + ' invalid clip ' + name)
  return {
    name,
    label: labels[name],
    tag: tag(name, entry.kind === '飞船'),
    duration: +duration.toFixed(6),
    loop:
      entry.kind === '飞船' ||
      (/^(Idle|Walking|Walk|Running|Run|Gallop$|Eating|Dance|Flying|Fast_Flying)/.test(name) &&
        !name.includes('Hit')),
  }
}
