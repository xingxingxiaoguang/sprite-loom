import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join, normalize } from 'node:path'
import { parseAst } from 'vite'

// Static module boundaries for code shared by the CLI, workers and browser.
test('runtime modules have one-way dependencies and no import cycles', () => {
  const layers = {
    'settings.js': [],
    'timing.js': [],
    inputs: [],
    samples: [],
    pipeline: [],
    'bake.js': ['inputs', 'samples', 'pipeline'],
    delivery: ['pipeline'],
    workbench: ['bake.js', 'delivery', 'pipeline', 'samples'],
  }
  const graph = new Map()
  for (const file of readdirSync('src', { recursive: true }).filter((f) => f.endsWith('.js'))) {
    const layer = file.split('/')[0]
    const dependencies = []
    graph.set(file, dependencies)
    const tree = parseAst(readFileSync(join('src', file), 'utf8'))
    for (const node of tree.body) {
      if (!node.source) continue
      const spec = node.source.value
      assert.ok(!spec.startsWith('node:'), file + ' depends on Node')
      if (!spec.startsWith('.')) continue
      const other = normalize(join(dirname(file), spec))
      const target = other.split('/')[0]
      assert.ok([layer, 'settings.js', 'timing.js', ...layers[layer]].includes(target), file + ' -> ' + other)
      if (other.endsWith('.js')) dependencies.push(other)
    }
  }
  const done = new Set()
  function visit(file, path = []) {
    assert.ok(graph.has(file), 'Missing ' + file)
    assert.ok(!path.includes(file), [...path, file].join(' -> '))
    if (done.has(file)) return
    for (const next of graph.get(file)) visit(next, [...path, file])
    done.add(file)
  }
  for (const file of graph.keys()) visit(file)
})
