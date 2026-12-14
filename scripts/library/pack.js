import { packSources } from './sources.js'
import { sourceZip } from './paths.js'

console.log('Packed', packSources(), 'verified sources into', sourceZip)
