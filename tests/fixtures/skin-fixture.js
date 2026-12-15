import * as T from 'three'
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

// One mesh, two separately weighted islands. The lower part stays still.
// The upper part translates, so the aligned silhouette must stay identical.
export async function skinFixture({ pulse = false, bursts = false } = {}) {
  const parts = [
    new T.BoxGeometry(2, 1, 1).translate(0, -1.35, 0),
    new T.SphereGeometry(1, 16, 10).translate(0, 1.1, 0),
  ]
  const g = mergeGeometries(parts)
  const count = g.attributes.position.count
  const bones = new Uint16Array(4 * count),
    weights = new Float32Array(4 * count)
  for (let i = 0; i < count; i++) {
    bones[4 * i] = i >= parts[0].attributes.position.count ? 1 : 0
    weights[4 * i] = 1
  }
  g.setAttribute('skinIndex', new T.Uint16BufferAttribute(bones, 4))
  g.setAttribute('skinWeight', new T.Float32BufferAttribute(weights, 4))
  const a = new T.Bone(),
    b = new T.Bone()
  a.name = 'rootJoint'
  b.name = 'movingJoint'
  a.add(b)
  const mesh = new T.SkinnedMesh(g, new T.MeshStandardMaterial({ color: 0x44c4aa }))
  mesh.add(a)
  mesh.bind(new T.Skeleton([a, b]))
  const track = new T.VectorKeyframeTrack(
    'movingJoint.position',
    [0, 0.25, 0.5, 0.75, 1],
    [0, 0, 0, 0.35, 0.28, 0, 0, 0, 0, -0.35, -0.28, 0, 0, 0, 0],
  )
  const tracks = [track]
  if (pulse)
    tracks.push(
      new T.VectorKeyframeTrack(
        'movingJoint.scale',
        [0, 7 / 24, 8 / 24, 9 / 24, 1],
        [1, 1, 1, 1, 1, 1, 0.985, 1, 1, 1, 1, 1, 1, 1, 1],
      ),
    )
  if (bursts) {
    const times = Array.from({ length: 37 }, (_, i) => i / 36)
    const scales = times.flatMap((_, t) => [(t >= 4 && t <= 8) || (t >= 22 && t <= 26) ? 0.985 : 1, 1, 1])
    tracks.push(new T.VectorKeyframeTrack('movingJoint.scale', times, scales))
  }
  const clip = new T.AnimationClip('test', 1, tracks)
  return exportAnimated(mesh, [clip])
}

export async function exportAnimated(mesh, animations) {
  const initial = globalThis.FileReader
  if (!initial)
    globalThis.FileReader = class {
      async readAsArrayBuffer(blob) {
        this.result = await blob.arrayBuffer()
        this.onloadend?.()
      }
    }
  try {
    return await new GLTFExporter().parseAsync(mesh, { binary: true, animations })
  } finally {
    if (!initial) delete globalThis.FileReader
  }
}
