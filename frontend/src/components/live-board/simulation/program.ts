import variant from '@jitl/quickjs-singlefile-browser-release-sync'
import { newQuickJSWASMModuleFromVariant, type QuickJSHandle } from 'quickjs-emscripten-core'
import { MAX_DRAWS } from './paint'

const engine = newQuickJSWASMModuleFromVariant(variant)
const primitives = ['line', 'arrow', 'rect', 'circle', 'ellipse', 'sphere', 'glow', 'text', 'path', 'arc', 'hotspot']

// No JS objects, functions or worker APIs cross into the guest. Even the drawing
// helpers are guest code. Treat the resulting string as untrusted input.
export async function compileProgram(code: string) {
  if (!code.trim() || code.length > 20_000) throw new Error('Supply 1–20,000 characters of JavaScript.')
  const vm = (await engine).newContext()
  vm.runtime.setMemoryLimit(8 * 1024 * 1024)
  vm.runtime.setMaxStackSize(256 * 1024)
  let deadline = performance.now() + 150
  vm.runtime.setInterruptHandler(() => performance.now() > deadline)

  function check(result: ReturnType<typeof vm.evalCode>) {
    if (result.error) {
      const message = result.error.consume(handle => vm.getString(handle)).slice(0, 220)
      throw new Error(message.includes('interrupted') ? 'Frame exceeded the execution time limit.' : message || 'Simulation failed.')
    }
    return result.value
  }

  let draw: QuickJSHandle
  try {
    draw = check(vm.evalCode(`(function(t, duration, value, stages) {
      'use strict';
      const W = 900, H = 480, progress = t / duration, commands = [];
      const stage = Math.min(Math.max(1, stages) - 1, Math.floor(progress * Math.max(1, stages)));
      const stageProgress = Math.min(1, progress * Math.max(1, stages) - stage);
      function emit(...args) {
        if (commands.length >= ${MAX_DRAWS}) throw Error('Use at most ${MAX_DRAWS} draws per frame.');
        commands.push(args);
      }
      ${primitives.map(name => `const ${name} = (...args) => emit('${name}', ...args);`).join('\n')}
      (function() {\n${code}\n})();
      return JSON.stringify(commands);
    })`, 'lesson.js', { type: 'global' }))
  } catch (error) {
    vm.dispose()
    throw error
  }
  return {
    frame(t: number, duration: number, value: number, stages: number): unknown {
      deadline = performance.now() + 40
      const args = [t, duration, value, stages].map(n => vm.newNumber(n))
      try {
        const json = check(vm.callFunction(draw, vm.undefined, args)).consume(handle => {
          if (vm.typeof(handle) !== 'string') throw new Error('Invalid frame output.')
          return vm.getString(handle)
        })
        if (json.length > 400_000) throw new Error('Reduce the complexity of the drawing.')
        return JSON.parse(json)
      } finally {
        args.forEach(arg => arg.dispose())
      }
    },
    dispose() {
      draw.dispose()
      vm.dispose()
    },
  }
}
