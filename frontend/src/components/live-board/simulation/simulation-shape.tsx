import { BaseBoxShapeUtil, T } from 'tldraw'
import { initialProps, type Simulation } from './scene'
import { Player } from './player'

export class SimulationShapeUtil extends BaseBoxShapeUtil<Simulation> {
  static override type = 'simulation' as const
  static override props = {
    w: T.positiveNumber, h: T.positiveNumber, code: T.string, title: T.string, duration: T.positiveNumber,
    parameter: T.string, min: T.number, max: T.number, value: T.number, space: T.boolean,
    paused: T.boolean, start: T.number, offset: T.number, speed: T.positiveNumber,
  }
  getDefaultProps() { return { ...initialProps } }
  override isAspectRatioLocked() { return true }
  override getAriaDescriptor(shape: Simulation) { return shape.props.title }
  getIndicatorPath({ props }: Simulation) {
    const path = new Path2D()
    path.roundRect(0, 0, props.w, props.h, 18 * props.w / 900)
    return path
  }
  component(shape: Simulation) { return <Player key={shape.props.code} shape={shape} /> }
}

