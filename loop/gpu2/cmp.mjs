import { PNG } from 'pngjs'; import { readFileSync } from 'node:fs'
const [a, b] = process.argv.slice(2).map((f) => PNG.sync.read(readFileSync(f)))
let sum = 0, n = 0; for (let y = 0; y < a.height; y++) for (let x = a.width / 2; x < a.width; x++) for (let k = 0; k < 3; k++) { sum += Math.abs(a.data[(y * a.width + x) * 4 + k] - b.data[(y * a.width + x) * 4 + k]); n++ }
console.log(process.argv[2].split('/').pop(), process.argv[3].split('/').pop(), (sum / n).toFixed(3))
